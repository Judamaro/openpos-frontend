// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, from, map, switchMap } from 'rxjs';
import { ApiClient, QueryValue } from '@core/api/api-client';
import { ExportAccepted } from '@shared/exports/export.models';
import {
  CashDifferencesByCashierReport,
  CashDifferencesReport,
  ReportKind,
  ReportResult,
} from './report-models';

/** Result of asking a report endpoint for `format=csv|pdf`: the file itself (200) or a job to follow (202). */
export type ExportOutcome =
  { kind: 'file'; response: HttpResponse<Blob> } | { kind: 'job'; jobId: string };

const OPTS = { skipErrorToast: true } as const;

@Injectable({ providedIn: 'root' })
export class ReportsApi {
  private readonly api = inject(ApiClient);

  report(kind: ReportKind, params: Record<string, QueryValue>): Observable<ReportResult> {
    return this.api.get<ReportResult>(`/reports/${kind}`, { params, ...OPTS });
  }

  cashDifferences(params: Record<string, QueryValue>): Observable<CashDifferencesReport> {
    return this.api.get<CashDifferencesReport>('/reports/cash-differences', { params, ...OPTS });
  }

  cashDifferencesByCashier(
    params: Record<string, QueryValue>,
  ): Observable<CashDifferencesByCashierReport> {
    return this.api.get<CashDifferencesByCashierReport>('/reports/cash-differences/by-cashier', {
      params,
      ...OPTS,
    });
  }

  /** `path` is `/reports/sales`, `/reports/payments`, `/reports/cash-differences`... with `format` in `params`. */
  export(path: string, params: Record<string, QueryValue>): Observable<ExportOutcome> {
    return this.api.getBlob(path, { params, ...OPTS }).pipe(
      switchMap((response) => {
        if (response.status !== 202) {
          return from(Promise.resolve<ExportOutcome>({ kind: 'file', response }));
        }
        return from((response.body ?? new Blob()).text()).pipe(
          map((text): ExportOutcome => ({ kind: 'job', jobId: parseAccepted(text).job_id })),
        );
      }),
    );
  }
}

export function parseAccepted(text: string): ExportAccepted {
  const body = JSON.parse(text) as Partial<ExportAccepted>;
  if (!body.job_id) throw new Error('202 without job_id');
  return body as ExportAccepted;
}
