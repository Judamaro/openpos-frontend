// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { CursorPage } from '@core/api/pagination';
import {
  CreateCustomerRequest,
  Customer,
  CustomerExport,
  CustomerListItem,
  CustomerSale,
  CustomerSalesQuery,
  CustomerSearchResult,
  CustomerStats,
  UpdateCustomerRequest,
} from './customer.models';

const QUIET = { skipErrorToast: true } as const;

/**
 * HTTP layer of the Customers module (CLI-01/02). There is no list endpoint: customers are found with `search`.
 * Errors are quiet: callers map CUSTOMER_DUPLICATE (`existing_id`), INVALID_DOCUMENT and field errors themselves.
 */
@Injectable({ providedIn: 'root' })
export class CustomersApi {
  private readonly api = inject(ApiClient);

  /** `GET /customers/search?q=&limit=` (max 50; name, document, phone or e-mail; `customers.read`). */
  search(q: string, limit = 10): Observable<CustomerSearchResult[]> {
    return this.api
      .get<{ data: CustomerSearchResult[] }>('/customers/search', {
        params: { q, limit },
        ...QUIET,
      })
      .pipe(map((r) => r.data));
  }

  /**
   * `GET /customers?q=&cursor=&limit=`: active customers by name, cursor paginated (`customers.read`). `q` filters
   * like `search`. Older backends do not have it (404/405): callers fall back to `search`.
   */
  list(q: string, cursor: string | null, limit = 50): Observable<CursorPage<CustomerListItem>> {
    return this.api.get<CursorPage<CustomerListItem>>('/customers', {
      params: { q: q.trim() || null, cursor, limit },
      ...QUIET,
    });
  }

  /** `POST /customers` (`customers.create`). The client chooses the UUID v7 `id`. */
  create(body: CreateCustomerRequest): Observable<Customer> {
    return this.api.post<Customer>('/customers', body, QUIET);
  }

  get(id: string): Observable<Customer> {
    return this.api.get<Customer>(`/customers/${id}`, QUIET);
  }

  /** `PATCH /customers/{id}` with `If-Match: "<version>"` (`customers.update`). */
  update(id: string, version: number, body: UpdateCustomerRequest): Observable<Customer> {
    return this.api.patch<Customer>(`/customers/${id}`, body, { version, ...QUIET });
  }

  /** `GET /customers/{id}/sales` (newest first; cursor pagination). */
  sales(id: string, q: CustomerSalesQuery = {}): Observable<CursorPage<CustomerSale>> {
    return this.api.get<CursorPage<CustomerSale>>(`/customers/${id}/sales`, {
      params: { from: q.from, to: q.to, cursor: q.cursor, limit: q.limit, sort: q.sort },
      ...QUIET,
    });
  }

  stats(id: string): Observable<CustomerStats> {
    return this.api.get<CustomerStats>(`/customers/${id}/stats`, QUIET);
  }

  /** `GET /customers/{id}/export`: the data held about the customer (audited by the backend). */
  exportData(id: string): Observable<CustomerExport> {
    return this.api.get<CustomerExport>(`/customers/${id}/export`, QUIET);
  }

  /** `POST /customers/{id}/anonymize` (`customers.delete`, sensitive: a supervisor override token is accepted). */
  anonymize(id: string, o: { overrideToken?: string } = {}): Observable<Customer> {
    return this.api.post<Customer>(`/customers/${id}/anonymize`, null, { ...QUIET, ...o });
  }
}
