// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable, map, of } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { AuthStore } from '@core/auth/auth.store';

/** A sellable variant offered by `<app-variant-picker>`. */
export interface VariantOption {
  id: string;
  sku: string;
  display_name: string;
  /** `null` when the source does not say (stock rows are always tracked). */
  track_stock: boolean | null;
}

interface PosRow {
  id: string;
  sku: string;
  display_name: string;
  track_stock: boolean;
}
interface CatalogVariant {
  id: string;
  sku: string;
  name_suffix: string | null;
  status: string;
}
interface CatalogProduct {
  name: string;
  track_stock: boolean;
  /** The default variant (always present). */
  variant?: CatalogVariant;
  /** Every variant; when a row does not carry them, the default one alone is offered. */
  variants?: CatalogVariant[];
}
interface StockRow {
  variant_id: string;
  sku: string;
  display_name: string;
}

export const MIN_VARIANT_QUERY = 2;

/**
 * Variant search for pickers. Uses `GET /pos/search` (`pos.catalog.read`: finds any active variant, including ones
 * that never had stock). Otherwise `GET /stock?q=` (`inventory.read`: only variants with a stock row in the branch),
 * unless the caller opts into `catalog` (purchasing: variants without stock yet), which uses `GET /products?q=`
 * (`catalog.read`: the active variants of the active products found) when the user may read the catalog.
 */
@Injectable({ providedIn: 'root' })
export class VariantSearch {
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthStore);

  search(
    q: string,
    branchId?: string | null,
    limit = 15,
    catalog = false,
  ): Observable<VariantOption[]> {
    const term = q.trim();
    if (term.length < MIN_VARIANT_QUERY) return of([]);
    if (this.auth.hasPermission('pos.catalog.read')) {
      return this.api
        .get<{ data: PosRow[] }>('/pos/search', {
          params: { q: term, limit },
          skipErrorToast: true,
        })
        .pipe(
          map((r) =>
            r.data.map((v) => ({
              id: v.id,
              sku: v.sku,
              display_name: v.display_name,
              track_stock: v.track_stock,
            })),
          ),
        );
    }
    if (catalog && this.auth.hasPermission('catalog.read')) {
      return this.api
        .get<{ data: CatalogProduct[] }>('/products', {
          params: { q: term, 'filter[status]': 'active', limit },
          skipErrorToast: true,
        })
        .pipe(
          map((r) =>
            r.data
              .flatMap((p) =>
                (p.variants ?? (p.variant ? [p.variant] : []))
                  .filter((v) => v.status === 'ACTIVE')
                  .map((v) => ({
                    id: v.id,
                    sku: v.sku,
                    display_name: v.name_suffix ? `${p.name} ${v.name_suffix}` : p.name,
                    track_stock: p.track_stock,
                  })),
              )
              .slice(0, limit),
          ),
        );
    }
    return this.api
      .get<{ data: StockRow[] }>('/stock', {
        params: { q: term, limit, branch_id: branchId },
        skipErrorToast: true,
      })
      .pipe(
        map((r) =>
          r.data.map((v) => ({
            id: v.variant_id,
            sku: v.sku,
            display_name: v.display_name,
            track_stock: null,
          })),
        ),
      );
  }
}
