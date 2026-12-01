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
interface StockRow {
  variant_id: string;
  sku: string;
  display_name: string;
}

export const MIN_VARIANT_QUERY = 2;

/**
 * Variant search for pickers. Uses `GET /pos/search` (`pos.catalog.read`: finds any active variant, including ones
 * that never had stock) and falls back to `GET /stock?q=` (`inventory.read`: only variants with a stock row).
 */
@Injectable({ providedIn: 'root' })
export class VariantSearch {
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthStore);

  search(q: string, branchId?: string | null, limit = 15): Observable<VariantOption[]> {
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
