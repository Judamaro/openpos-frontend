// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import {
  CreateCustomerRequest,
  CreatedCustomer,
  CustomerSearchResult,
  PosCategory,
  PosDenomination,
  PosLookup,
  PosPaymentMethod,
  PosVariant,
} from './models';

const QUIET = { skipErrorToast: true } as const;

/** HTTP layer of the POS catalog, customers and payment methods (cart operations live in `shared/sales`). */
@Injectable({ providedIn: 'root' })
export class PosApi {
  private readonly api = inject(ApiClient);

  /** Resolves a scanned code: barcode, then SKU, then scale barcode (CODE_NOT_FOUND 404, CODE_AMBIGUOUS 409). */
  lookup(code: string): Observable<PosLookup> {
    return this.api.get<PosLookup>('/pos/lookup', { params: { code }, ...QUIET });
  }

  search(q: string, categoryId?: string | null, limit = 24): Observable<PosVariant[]> {
    return this.api
      .get<{ data: PosVariant[] }>('/pos/search', {
        params: { q, category_id: categoryId, limit },
        ...QUIET,
      })
      .pipe(map((r) => r.data));
  }

  /** Needs `catalog.read`; callers hide the category filter when it fails. */
  categories(): Observable<PosCategory[]> {
    return this.api.get<{ data: PosCategory[] }>('/categories', QUIET).pipe(map((r) => r.data));
  }

  searchCustomers(q: string, limit = 10): Observable<CustomerSearchResult[]> {
    return this.api
      .get<{ data: CustomerSearchResult[] }>('/customers/search', {
        params: { q, limit },
        ...QUIET,
      })
      .pipe(map((r) => r.data));
  }

  createCustomer(body: CreateCustomerRequest): Observable<CreatedCustomer> {
    return this.api.post<CreatedCustomer>('/customers', body, QUIET);
  }

  /** Active methods offered in the branch (`GET /payment-methods?active=true&branch_id=`). */
  paymentMethods(branchId: string | null): Observable<PosPaymentMethod[]> {
    return this.api
      .get<{ data: PosPaymentMethod[] }>('/payment-methods', {
        params: { active: true, branch_id: branchId },
        ...QUIET,
      })
      .pipe(map((r) => r.data));
  }

  denominations(currency: string): Observable<PosDenomination[]> {
    return this.api
      .get<{ data: PosDenomination[] }>(`/currencies/${currency}/denominations`, QUIET)
      .pipe(map((r) => r.data));
  }
}
