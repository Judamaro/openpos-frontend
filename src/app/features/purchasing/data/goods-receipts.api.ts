// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { CursorPage } from '@core/api/pagination';
import {
  CreateGoodsReceiptRequest,
  GoodsReceipt,
  GoodsReceiptListQuery,
  ReceiptLineInput,
} from './models';

const QUIET = { skipErrorToast: true } as const;

/**
 * COM-03: goods receipts. Reads need `purchasing.suppliers.read`; drafts `purchasing.receipts.create` (a direct one
 * also `purchasing.receipts.direct`); posting `purchasing.receipts.post`. Errors are quiet.
 */
@Injectable({ providedIn: 'root' })
export class GoodsReceiptsApi {
  private readonly api = inject(ApiClient);

  /** `GET /goods-receipts`, newest first. */
  list(o: GoodsReceiptListQuery = {}): Observable<CursorPage<GoodsReceipt>> {
    return this.api.get<CursorPage<GoodsReceipt>>('/goods-receipts', {
      params: {
        supplier_id: o.supplier_id,
        purchase_order_id: o.purchase_order_id,
        status: o.status,
        cursor: o.cursor,
        limit: o.limit ?? 50,
      },
      ...QUIET,
    });
  }

  get(id: string): Observable<GoodsReceipt> {
    return this.api.get<GoodsReceipt>(`/goods-receipts/${id}`, QUIET);
  }

  create(body: CreateGoodsReceiptRequest): Observable<GoodsReceipt> {
    return this.api.post<GoodsReceipt>('/goods-receipts', body, QUIET);
  }

  /** Replaces the lines of a DRAFT receipt, with `If-Match`. */
  replaceLines(id: string, version: number, lines: ReceiptLineInput[]): Observable<GoodsReceipt> {
    return this.api.put<GoodsReceipt>(
      `/goods-receipts/${id}/lines`,
      { lines },
      { version, ...QUIET },
    );
  }

  /**
   * The goods enter the stock. `key` is the Idempotency-Key of the logical operation (kept on an override retry);
   * receiving more than is pending needs `purchasing.receipts.over_receive` or the supervisor's `overrideToken`.
   */
  post(id: string, version: number, key: string, overrideToken?: string): Observable<GoodsReceipt> {
    return this.api.post<GoodsReceipt>(`/goods-receipts/${id}/post`, null, {
      version,
      idempotencyKey: key,
      overrideToken,
      ...QUIET,
    });
  }

  /** Abandons a DRAFT receipt. */
  cancel(id: string, version: number): Observable<GoodsReceipt> {
    return this.api.post<GoodsReceipt>(`/goods-receipts/${id}/cancel`, null, { version, ...QUIET });
  }
}
