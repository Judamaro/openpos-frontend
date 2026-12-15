// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { ApiClient } from '@core/api/api-client';
import { CursorPage } from '@core/api/pagination';
import {
  CountItem,
  CountMode,
  CountStatus,
  CreateStockCountRequest,
  StockCount,
  StockCountLine,
  UncountedPolicy,
} from './models';

const OPTS = { skipErrorToast: true };
const PAGE = 25;
/** Lines per page of the count detail. */
export const COUNT_LINES_PAGE = 50;

/** INV-04: physical counts (`/stock-counts`). */
@Injectable({ providedIn: 'root' })
export class StockCountsApi {
  private readonly api = inject(ApiClient);

  list(
    branchId: string | null,
    status: CountStatus | '',
    cursor: string | null,
    sort: string | null = null,
  ): Observable<CursorPage<StockCount>> {
    return this.api.get<CursorPage<StockCount>>('/stock-counts', {
      params: { branch_id: branchId, status, cursor, limit: PAGE, sort },
      ...OPTS,
    });
  }

  /** The count with one page of its lines; `differences` keeps the lines with a difference (not while blind). */
  get(
    id: string,
    q: {
      cursor?: string | null;
      differences?: boolean;
      sort?: string | null;
      limit?: number;
    } = {},
  ): Observable<StockCount> {
    return this.api.get<StockCount>(`/stock-counts/${id}`, {
      params: {
        'filter[difference]': q.differences ? true : undefined,
        cursor: q.cursor,
        limit: q.limit ?? COUNT_LINES_PAGE,
        sort: q.sort,
      },
      ...OPTS,
    });
  }

  create(body: CreateStockCountRequest): Observable<StockCount> {
    return this.api.post<StockCount>('/stock-counts', body, OPTS);
  }

  /** SET replaces the counted quantity, ADD sums to it; returns the lines as they are afterwards. */
  record(
    id: string,
    mode: CountMode,
    items: CountItem[],
    asUser?: string,
  ): Observable<StockCountLine[]> {
    return this.api
      .put<{ updated: StockCountLine[] }>(
        `/stock-counts/${id}/lines`,
        { mode, items },
        { ...OPTS, asUser },
      )
      .pipe(map((r) => r.updated));
  }

  submit(
    id: string,
    uncounted: UncountedPolicy,
    version: number,
    asUser?: string,
  ): Observable<StockCount> {
    return this.api.post<StockCount>(
      `/stock-counts/${id}/submit`,
      { uncounted },
      { version, asUser, ...OPTS },
    );
  }

  reopen(id: string, version: number, asUser?: string): Observable<StockCount> {
    return this.api.post<StockCount>(`/stock-counts/${id}/reopen`, null, {
      version,
      asUser,
      ...OPTS,
    });
  }

  /** `key` is kept by the caller while the outcome is unknown and on a supervisor override retry. */
  post(
    id: string,
    version: number,
    key: string,
    overrideToken?: string,
    asUser?: string,
  ): Observable<StockCount> {
    return this.api.post<StockCount>(`/stock-counts/${id}/post`, null, {
      version,
      idempotencyKey: key,
      overrideToken,
      asUser,
      ...OPTS,
    });
  }

  cancel(id: string, version: number, asUser?: string): Observable<StockCount> {
    return this.api.post<StockCount>(`/stock-counts/${id}/cancel`, null, {
      version,
      asUser,
      ...OPTS,
    });
  }
}
