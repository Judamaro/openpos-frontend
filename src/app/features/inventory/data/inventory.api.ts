// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable, shareReplay } from 'rxjs';
import { map } from 'rxjs/operators';
import { ApiClient } from '@core/api/api-client';
import { CursorPage } from '@core/api/pagination';
import {
  AdjustmentReason,
  AdjustmentStatus,
  AlertStatus,
  CreateAdjustmentRequest,
  DiscrepancyStatus,
  InitialStockResult,
  InventorySettings,
  ReorderSuggestion,
  StockAdjustment,
  StockAlert,
  StockDiscrepancy,
  StockLevel,
  StockMovement,
} from './models';

const OPTS = { skipErrorToast: true };
const PAGE = 25;

/** INV-01..03: stock, kardex, adjustments, initial stock, alerts, discrepancies and settings. */
@Injectable({ providedIn: 'root' })
export class InventoryApi {
  private readonly api = inject(ApiClient);
  private reasons$?: Observable<AdjustmentReason[]>;

  // --- stock -------------------------------------------------------------------------------------------------
  stock(q: {
    branchId: string | null;
    low: boolean;
    q: string;
    cursor: string | null;
    sort?: string | null;
  }): Observable<CursorPage<StockLevel>> {
    return this.api.get<CursorPage<StockLevel>>('/stock', {
      params: {
        branch_id: q.branchId,
        'filter[low]': q.low ? true : undefined,
        q: q.q.trim(),
        cursor: q.cursor,
        limit: PAGE,
        sort: q.sort,
      },
      ...OPTS,
    });
  }

  movements(
    variantId: string,
    branchId: string | null,
    cursor: string | null,
    sort: string | null = null,
  ): Observable<CursorPage<StockMovement>> {
    return this.api.get<CursorPage<StockMovement>>(`/stock/${variantId}/movements`, {
      params: { branch_id: branchId, cursor, limit: PAGE, sort },
      ...OPTS,
    });
  }

  /**
   * `If-Match` = version of the STOCK LEVEL. `null` clears the branch override; `"0"` disables alerts.
   * The backend reads this field as a JSON number (no string converter on `Patchable<decimal?>`), so it is sent as one.
   */
  setThreshold(
    variantId: string,
    branchId: string | null,
    threshold: string | null,
    version: number,
  ): Observable<StockLevel> {
    return this.api.patch<StockLevel>(
      `/stock/${variantId}/threshold`,
      { low_stock_threshold: threshold === null ? null : Number(threshold) },
      { params: { branch_id: branchId }, version, ...OPTS },
    );
  }

  reorderSuggestions(branchId: string | null): Observable<ReorderSuggestion[]> {
    return this.api
      .get<{ data: ReorderSuggestion[] }>('/stock/reorder-suggestions', {
        params: { branch_id: branchId },
        ...OPTS,
      })
      .pipe(map((r) => r.data));
  }

  // --- adjustments -------------------------------------------------------------------------------------------
  /** Read-only catalog (cached for the session of the service). */
  reasons(): Observable<AdjustmentReason[]> {
    return (this.reasons$ ??= this.api
      .get<{ data: AdjustmentReason[] }>('/adjustment-reasons', OPTS)
      .pipe(
        map((r) => r.data.filter((x) => x.is_active)),
        shareReplay({ bufferSize: 1, refCount: false }),
      ));
  }

  adjustments(
    branchId: string | null,
    status: AdjustmentStatus | '',
    cursor: string | null,
    sort: string | null = null,
  ): Observable<CursorPage<StockAdjustment>> {
    return this.api.get<CursorPage<StockAdjustment>>('/stock-adjustments', {
      params: { branch_id: branchId, status, cursor, limit: PAGE, sort },
      ...OPTS,
    });
  }

  adjustment(id: string): Observable<StockAdjustment> {
    return this.api.get<StockAdjustment>(`/stock-adjustments/${id}`, OPTS);
  }

  /** `key` must be created by the caller and reused on an override retry; the token is the supervisor's. */
  createAdjustment(
    body: CreateAdjustmentRequest,
    key: string,
    overrideToken?: string,
  ): Observable<StockAdjustment> {
    return this.api.post<StockAdjustment>('/stock-adjustments', body, {
      idempotencyKey: key,
      overrideToken,
      ...OPTS,
    });
  }

  postAdjustment(id: string, key: string, overrideToken?: string): Observable<StockAdjustment> {
    return this.api.post<StockAdjustment>(`/stock-adjustments/${id}/post`, null, {
      idempotencyKey: key,
      overrideToken,
      ...OPTS,
    });
  }

  reverseAdjustment(
    id: string,
    note: string | null,
    key: string,
    overrideToken?: string,
  ): Observable<StockAdjustment> {
    return this.api.post<StockAdjustment>(
      `/stock-adjustments/${id}/reverse`,
      { note },
      { idempotencyKey: key, overrideToken, ...OPTS },
    );
  }

  // --- initial stock -----------------------------------------------------------------------------------------
  importInitialStock(
    file: File,
    branchId: string | null,
    key: string,
  ): Observable<InitialStockResult> {
    const form = new FormData();
    form.append('file', file, file.name);
    return this.api.upload<InitialStockResult>('/imports/initial-stock', form, {
      params: { branch_id: branchId },
      idempotencyKey: key,
      ...OPTS,
    });
  }

  // --- alerts / discrepancies --------------------------------------------------------------------------------
  alerts(
    branchId: string | null,
    status: AlertStatus,
    cursor: string | null,
    sort: string | null = null,
  ): Observable<CursorPage<StockAlert>> {
    return this.api.get<CursorPage<StockAlert>>('/stock-alerts', {
      params: { branch_id: branchId, status, cursor, limit: PAGE, sort },
      ...OPTS,
    });
  }

  dismissAlert(id: string): Observable<StockAlert> {
    return this.api.post<StockAlert>(`/stock-alerts/${id}/dismiss`, null, OPTS);
  }

  discrepancies(
    branchId: string | null,
    status: DiscrepancyStatus,
    cursor: string | null,
    sort: string | null = null,
  ): Observable<CursorPage<StockDiscrepancy>> {
    return this.api.get<CursorPage<StockDiscrepancy>>('/stock-discrepancies', {
      params: { branch_id: branchId, status, cursor, limit: PAGE, sort },
      ...OPTS,
    });
  }

  resolveDiscrepancy(id: string, note: string | null): Observable<StockDiscrepancy> {
    return this.api.post<StockDiscrepancy>(`/stock-discrepancies/${id}/resolve`, { note }, OPTS);
  }

  // --- settings ----------------------------------------------------------------------------------------------
  settings(): Observable<InventorySettings> {
    return this.api.get<InventorySettings>('/settings/inventory', OPTS);
  }

  /** `version` is 0 while nothing is stored. */
  updateSettings(threshold: string, version: number): Observable<InventorySettings> {
    return this.api.put<InventorySettings>(
      '/settings/inventory',
      { adjustment_approval_threshold: threshold },
      { version, ...OPTS },
    );
  }
}
