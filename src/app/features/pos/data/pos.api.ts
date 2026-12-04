// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable, map, of, switchMap } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { PosCategory, PosDenomination, PosLookup, PosPaymentMethod, PosVariant } from './models';

const QUIET = { skipErrorToast: true } as const;
/** Page size of `GET /pos/catalog-snapshot` (the backend maximum). */
const SNAPSHOT_PAGE = 2000;
/** Safety stop: 10 pages are 20,000 variants, far more than a store sells from one screen. */
const SNAPSHOT_MAX_PAGES = 10;

interface CatalogSnapshot {
  changed: PosVariant[];
  deleted: string[];
  next_cursor: string | null;
  has_more: boolean;
}

/** HTTP layer of the POS catalog and payment methods (customers live in `shared/customers`) (cart operations live in `shared/sales`). */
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

  /**
   * Every sellable variant (active product and variant), with the branch stock: the full `GET /pos/catalog-snapshot`
   * from the start, page by page. Removed items only come back as `deleted` ids, so `changed` is the catalog.
   */
  catalog(): Observable<PosVariant[]> {
    const page = (since: string | null, acc: PosVariant[], n: number): Observable<PosVariant[]> =>
      this.api
        .get<CatalogSnapshot>('/pos/catalog-snapshot', {
          params: { since, limit: SNAPSHOT_PAGE },
          ...QUIET,
        })
        .pipe(
          switchMap((r) => {
            // A variant deactivated while paging comes back as `deleted` in a later page: drop its earlier copy.
            const gone = new Set(r.deleted);
            const all = [...acc.filter((v) => !gone.has(v.id)), ...r.changed];
            return r.has_more && r.next_cursor && n < SNAPSHOT_MAX_PAGES
              ? page(r.next_cursor, all, n + 1)
              : // A variant edited while paging shows up again later: keep its latest version.
                of([...new Map(all.map((v) => [v.id, v])).values()]);
          }),
        );
    return page(null, [], 1);
  }

  /** Needs `catalog.read`; callers hide the category filter when it fails. */
  categories(): Observable<PosCategory[]> {
    return this.api.get<{ data: PosCategory[] }>('/categories', QUIET).pipe(map((r) => r.data));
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
