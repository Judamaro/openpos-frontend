// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { CursorPage } from '@core/api/pagination';
import {
  CreatePurchaseOrderRequest,
  PurchaseLineInput,
  PurchaseOrder,
  PurchaseOrderListQuery,
  UpdatePurchaseOrderRequest,
} from './models';

const QUIET = { skipErrorToast: true } as const;

/**
 * COM-02: purchase orders. Reads need `purchasing.suppliers.read`; creating and editing drafts, cancelling and
 * closing need `purchasing.orders.manage`; approving needs `purchasing.orders.approve`. Errors are quiet.
 */
@Injectable({ providedIn: 'root' })
export class PurchaseOrdersApi {
  private readonly api = inject(ApiClient);

  /** `GET /purchase-orders`, newest first. */
  list(o: PurchaseOrderListQuery = {}): Observable<CursorPage<PurchaseOrder>> {
    return this.api.get<CursorPage<PurchaseOrder>>('/purchase-orders', {
      params: {
        supplier_id: o.supplier_id,
        branch_id: o.branch_id,
        status: o.status,
        cursor: o.cursor,
        limit: o.limit ?? 50,
      },
      ...QUIET,
    });
  }

  get(id: string): Observable<PurchaseOrder> {
    return this.api.get<PurchaseOrder>(`/purchase-orders/${id}`, QUIET);
  }

  /** A DRAFT order (1 to 500 lines, each variant once, every one tracking stock). */
  create(body: CreatePurchaseOrderRequest): Observable<PurchaseOrder> {
    return this.api.post<PurchaseOrder>('/purchase-orders', body, QUIET);
  }

  /** Header of a DRAFT order, with `If-Match`. */
  update(id: string, version: number, body: UpdatePurchaseOrderRequest): Observable<PurchaseOrder> {
    return this.api.patch<PurchaseOrder>(`/purchase-orders/${id}`, body, { version, ...QUIET });
  }

  /** Replaces the lines of a DRAFT order, with `If-Match`. */
  replaceLines(id: string, version: number, lines: PurchaseLineInput[]): Observable<PurchaseOrder> {
    return this.api.put<PurchaseOrder>(
      `/purchase-orders/${id}/lines`,
      { lines },
      { version, ...QUIET },
    );
  }

  approve(id: string, version: number): Observable<PurchaseOrder> {
    return this.api.post<PurchaseOrder>(`/purchase-orders/${id}/approve`, null, {
      version,
      ...QUIET,
    });
  }

  /** A DRAFT or APPROVED order that received nothing. */
  cancel(id: string, version: number): Observable<PurchaseOrder> {
    return this.api.post<PurchaseOrder>(`/purchase-orders/${id}/cancel`, null, {
      version,
      ...QUIET,
    });
  }

  /** Gives up what is still pending of an APPROVED or PARTIALLY_RECEIVED order. */
  close(id: string, version: number): Observable<PurchaseOrder> {
    return this.api.post<PurchaseOrder>(`/purchase-orders/${id}/close`, null, {
      version,
      ...QUIET,
    });
  }
}
