// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable, from, map, switchMap } from 'rxjs';
import { ApiClient, QueryValue } from '@core/api/api-client';
import { CursorPage } from '@core/api/pagination';
import {
  AddLineRequest,
  CompleteSaleRequest,
  CreateSaleRequest,
  DiscountReason,
  DiscountRequest,
  PaymentRequest,
  PricingPreview,
  PricingPreviewRequest,
  PrintStatusRequest,
  ReceiptDocument,
  CancelLayawayRequest,
  Sale,
  SaleSummary,
  SalesSettings,
  SalesSettingsRequest,
  StartLayawayRequest,
  SplitSaleRequest,
  UpdateLineRequest,
  VoidReason,
  VoidSaleRequest,
} from './sale.models';

const QUIET = { skipErrorToast: true } as const;

function toBytes(blob: Blob | null): Observable<Uint8Array> {
  return from((blob ?? new Blob()).arrayBuffer()).pipe(map((b) => new Uint8Array(b)));
}

/** Per-call extras: the supervisor override token (retry of an override-able 403) and the Idempotency-Key. */
export interface SaleCallOptions {
  overrideToken?: string;
  idempotencyKey?: string;
}

/**
 * HTTP layer of the Sales module (POS, sales history). Every mutation of a DRAFT needs `If-Match: <sale.version>`
 * and returns the recalculated sale. Decimals travel as strings: the backend declares `[QuantityString]` on
 * `quantity` and `[MoneyString]` on `unit_price`, discount `value`, `amount` and `tendered_amount`.
 */
@Injectable({ providedIn: 'root' })
export class SalesApi {
  private readonly api = inject(ApiClient);

  /** `POST /sales` (Idempotency-Key; the client chooses the UUID v7 id). */
  create(body: CreateSaleRequest, idempotencyKey: string): Observable<Sale> {
    return this.api.post<Sale>('/sales', body, { idempotencyKey, ...QUIET });
  }

  /**
   * `GET /sales` (needs `sales.create`). A caller without `sales.receipt.reprint`/`reports.sales.read` only sees his own
   * sales, except the PARKED ones (any cashier of the register resumes them, POS-02) and the PARTIALLY_PAID ones (a layaway
   * is paid at any register of the branch, PAG-03): those are listed whoever created them.
   */
  search(params: Record<string, QueryValue>): Observable<CursorPage<SaleSummary>> {
    return this.api.get<CursorPage<SaleSummary>>('/sales', { params, ...QUIET });
  }

  get(id: string): Observable<Sale> {
    return this.api.get<Sale>(`/sales/${id}`, QUIET);
  }

  addLine(
    id: string,
    version: number,
    body: AddLineRequest,
    o: SaleCallOptions = {},
  ): Observable<Sale> {
    return this.api.post<Sale>(`/sales/${id}/lines`, body, { version, ...QUIET, ...o });
  }

  updateLine(
    id: string,
    lineId: string,
    version: number,
    body: UpdateLineRequest,
    o: SaleCallOptions = {},
  ): Observable<Sale> {
    return this.api.patch<Sale>(`/sales/${id}/lines/${lineId}`, body, {
      version,
      ...QUIET,
      ...o,
    });
  }

  removeLine(
    id: string,
    lineId: string,
    version: number,
    o: SaleCallOptions = {},
  ): Observable<Sale> {
    return this.api.delete<Sale>(`/sales/${id}/lines/${lineId}`, { version, ...QUIET, ...o });
  }

  setLineDiscount(
    id: string,
    lineId: string,
    version: number,
    body: DiscountRequest,
    o: SaleCallOptions = {},
  ): Observable<Sale> {
    return this.api.put<Sale>(`/sales/${id}/lines/${lineId}/discount`, body, {
      version,
      ...QUIET,
      ...o,
    });
  }

  clearLineDiscount(id: string, lineId: string, version: number): Observable<Sale> {
    return this.api.delete<Sale>(`/sales/${id}/lines/${lineId}/discount`, { version, ...QUIET });
  }

  setDocumentDiscount(
    id: string,
    version: number,
    body: DiscountRequest,
    o: SaleCallOptions = {},
  ): Observable<Sale> {
    return this.api.put<Sale>(`/sales/${id}/discount`, body, { version, ...QUIET, ...o });
  }

  clearDocumentDiscount(id: string, version: number): Observable<Sale> {
    return this.api.delete<Sale>(`/sales/${id}/discount`, { version, ...QUIET });
  }

  setCustomer(id: string, version: number, customerId: string): Observable<Sale> {
    return this.api.post<Sale>(
      `/sales/${id}/customer`,
      { customer_id: customerId },
      { version, ...QUIET },
    );
  }

  discard(id: string, version: number): Observable<Sale> {
    return this.api.post<Sale>(`/sales/${id}/discard`, null, { version, ...QUIET });
  }

  /** POS-02: DRAFT -> PARKED with an optional label (at most 40 characters); the sale can no longer be edited. */
  park(id: string, version: number, label: string | null): Observable<Sale> {
    return this.api.post<Sale>(`/sales/${id}/park`, { label }, { version, ...QUIET });
  }

  /** POS-02: PARKED -> DRAFT, from a terminal of the same register with its cash session open. */
  resume(id: string, version: number): Observable<Sale> {
    return this.api.post<Sale>(`/sales/${id}/resume`, null, { version, ...QUIET });
  }

  /** POS-05: splits a DRAFT into 2 to 10 child DRAFTs charged separately (If-Match + Idempotency-Key). */
  split(
    id: string,
    version: number,
    body: SplitSaleRequest,
    idempotencyKey: string,
  ): Observable<Sale[]> {
    return this.api
      .post<{ data: Sale[] }>(`/sales/${id}/split`, body, { version, idempotencyKey, ...QUIET })
      .pipe(map((r) => r.data));
  }

  /** `POST /sales/{id}/complete`: If-Match + Idempotency-Key (the same key on every retry of one attempt). */
  complete(
    id: string,
    version: number,
    body: CompleteSaleRequest,
    idempotencyKey: string,
    o: Pick<SaleCallOptions, 'overrideToken'> = {},
  ): Observable<Sale> {
    return this.api.post<Sale>(`/sales/${id}/complete`, body, {
      version,
      idempotencyKey,
      ...QUIET,
      ...o,
    });
  }

  /**
   * PAG-03 `POST /sales/{id}/layaway`: DRAFT -> PARTIALLY_PAID with a deposit (If-Match + Idempotency-Key). Needs an identified
   * customer; reserves the stock and freezes the prices; no ticket number yet.
   */
  startLayaway(
    id: string,
    version: number,
    body: StartLayawayRequest,
    idempotencyKey: string,
  ): Observable<Sale> {
    return this.api.post<Sale>(`/sales/${id}/layaway`, body, { version, idempotencyKey, ...QUIET });
  }

  /**
   * PAG-03 `POST /sales/{id}/payments`: payments on a layaway, at any register of its branch (If-Match + Idempotency-Key).
   * When they reach the balance the sale comes back COMPLETED, with its ticket number.
   */
  addLayawayPayments(
    id: string,
    version: number,
    payments: PaymentRequest[],
    idempotencyKey: string,
  ): Observable<Sale> {
    return this.api.post<Sale>(
      `/sales/${id}/payments`,
      { payments },
      { version, idempotencyKey, ...QUIET },
    );
  }

  /** PAG-03 `POST /sales/{id}/cancel-layaway` (`sales.layaway.cancel`; If-Match + Idempotency-Key). */
  cancelLayaway(
    id: string,
    version: number,
    body: CancelLayawayRequest,
    idempotencyKey: string,
    o: Pick<SaleCallOptions, 'overrideToken'> = {},
  ): Observable<Sale> {
    return this.api.post<Sale>(`/sales/${id}/cancel-layaway`, body, {
      version,
      idempotencyKey,
      ...QUIET,
      ...o,
    });
  }

  /** PAG-03 `GET /settings/sales` (`settings.payments.manage`): the layaway rules. */
  settings(): Observable<SalesSettings> {
    return this.api.get<SalesSettings>('/settings/sales', QUIET);
  }

  /** PAG-03 `PATCH /settings/sales` (audited): what is not sent stays. */
  saveSettings(body: SalesSettingsRequest): Observable<SalesSettings> {
    return this.api.patch<SalesSettings>('/settings/sales', body, QUIET);
  }

  /** `POST /sales/{id}/void` (Idempotency-Key, no If-Match). */
  void(
    id: string,
    body: VoidSaleRequest,
    idempotencyKey: string,
    o: Pick<SaleCallOptions, 'overrideToken'> = {},
  ): Observable<Sale> {
    return this.api.post<Sale>(`/sales/${id}/void`, body, { idempotencyKey, ...QUIET, ...o });
  }

  receipt(id: string): Observable<ReceiptDocument> {
    return this.api.get<ReceiptDocument>(`/sales/${id}/receipt`, {
      params: { format: 'json' },
      ...QUIET,
    });
  }

  /** `POST /sales/{id}/reprint?format=json`: the receipt as a copy (free for the last sale of the open session). */
  reprint(id: string): Observable<ReceiptDocument> {
    return this.api.post<ReceiptDocument>(`/sales/${id}/reprint`, null, {
      params: { format: 'json' },
      ...QUIET,
    });
  }

  /** `GET /sales/{id}/receipt?format=escpos`: the ticket as ESC/POS bytes for the paper and codepage of `printerId`. */
  receiptEscPos(id: string, printerId: string): Observable<Uint8Array> {
    return this.api
      .getBlob(`/sales/${id}/receipt`, {
        params: { format: 'escpos', printer_id: printerId },
        ...QUIET,
      })
      .pipe(switchMap((r) => toBytes(r.body)));
  }

  /** `POST /sales/{id}/reprint?format=escpos`: the copy as ESC/POS bytes (counted and audited like the JSON copy). */
  reprintEscPos(id: string, printerId: string): Observable<Uint8Array> {
    return this.api
      .postBlob(`/sales/${id}/reprint`, null, {
        params: { format: 'escpos', printer_id: printerId },
        ...QUIET,
      })
      .pipe(switchMap((b) => toBytes(b)));
  }

  /** The client reports the result of printing (browser or direct); the sale itself never changes. */
  printStatus(id: string, body: PrintStatusRequest): Observable<unknown> {
    return this.api.post(`/sales/${id}/print-status`, body, QUIET);
  }

  discountReasons(): Observable<DiscountReason[]> {
    return this.api
      .get<{ data: DiscountReason[] }>('/discount-reasons', QUIET)
      .pipe(map((r) => r.data));
  }

  voidReasons(): Observable<VoidReason[]> {
    return this.api.get<{ data: VoidReason[] }>('/void-reasons', QUIET).pipe(map((r) => r.data));
  }

  /** `POST /pricing/preview`: totals + `cash_rounding_adjustment` / `payable_in_cash` without persisting anything. */
  previewPricing(body: PricingPreviewRequest): Observable<PricingPreview> {
    return this.api.post<PricingPreview>('/pricing/preview', body, QUIET);
  }
}
