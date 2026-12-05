// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { CursorPage } from '@core/api/pagination';
import {
  CreateSupplierRequest,
  Supplier,
  SupplierListQuery,
  SupplierProduct,
  SupplierProductInput,
  UpdateSupplierRequest,
} from './models';

const QUIET = { skipErrorToast: true } as const;

/**
 * COM-01: suppliers and the variants they sell. Reads need `purchasing.suppliers.read`, changes
 * `purchasing.suppliers.manage`. Errors are quiet: callers map SUPPLIER_DUPLICATE, SUPPLIER_IN_USE and field errors.
 */
@Injectable({ providedIn: 'root' })
export class SuppliersApi {
  private readonly api = inject(ApiClient);

  /** `GET /suppliers`: by name; `q` searches the name, tax id and code. */
  list(o: SupplierListQuery = {}): Observable<CursorPage<Supplier>> {
    return this.api.get<CursorPage<Supplier>>('/suppliers', {
      params: { q: o.q?.trim() || null, status: o.status, cursor: o.cursor, limit: o.limit ?? 50 },
      ...QUIET,
    });
  }

  get(id: string): Observable<Supplier> {
    return this.api.get<Supplier>(`/suppliers/${id}`, QUIET);
  }

  create(body: CreateSupplierRequest): Observable<Supplier> {
    return this.api.post<Supplier>('/suppliers', body, QUIET);
  }

  /** `PATCH /suppliers/{id}` with `If-Match`; `status` activates or deactivates it. */
  update(id: string, version: number, body: UpdateSupplierRequest): Observable<Supplier> {
    return this.api.patch<Supplier>(`/suppliers/${id}`, body, { version, ...QUIET });
  }

  /** Only a supplier without purchase orders or receipts (SUPPLIER_IN_USE otherwise: deactivate it). */
  delete(id: string): Observable<void> {
    return this.api.delete<void>(`/suppliers/${id}`, QUIET);
  }

  /** `GET /suppliers/{id}/products`, oldest relation first. */
  products(
    id: string,
    cursor: string | null,
    limit = 100,
  ): Observable<CursorPage<SupplierProduct>> {
    return this.api.get<CursorPage<SupplierProduct>>(`/suppliers/${id}/products`, {
      params: { cursor, limit },
      ...QUIET,
    });
  }

  /**
   * `PUT /suppliers/{id}/products` (1 to 500 items): upserts them; with `replace` the relations not listed are
   * removed. `is_preferred: true` makes the supplier the only preferred one of the variant.
   */
  upsertProducts(
    id: string,
    items: SupplierProductInput[],
    replace = false,
  ): Observable<SupplierProduct[]> {
    return this.api
      .put<{ data: SupplierProduct[] }>(`/suppliers/${id}/products`, { items, replace }, QUIET)
      .pipe(map((r) => r.data));
  }
}
