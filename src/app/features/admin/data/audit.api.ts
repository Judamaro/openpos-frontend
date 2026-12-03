// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiClient, QueryValue } from '@core/api/api-client';
import { CursorPage } from '@core/api/pagination';
import { ExportOutcome, fetchExport } from '@shared/exports/export-outcome';
import { AuditArchive, AuditEntry, AuditVerification } from './platform.models';

const OPTS = { skipErrorToast: true } as const;

/** SEG-01: `/audit` (needs `audit.read`), `/audit/export` (`audit.export`). */
@Injectable({ providedIn: 'root' })
export class AuditApi {
  private readonly api = inject(ApiClient);

  list(
    params: Record<string, QueryValue>,
    cursor: string | null,
    limit = 50,
    sort: string | null = null,
  ): Observable<CursorPage<AuditEntry>> {
    return this.api.get<CursorPage<AuditEntry>>('/audit', {
      params: { ...params, cursor, limit, sort },
      ...OPTS,
    });
  }

  /** Walks the hash chain of the range; always 200, check `valid`. */
  verify(range: { from?: string; to?: string }): Observable<AuditVerification> {
    return this.api.get<AuditVerification>('/audit/verify', { params: range, ...OPTS });
  }

  /** `format=csv|pdf`; more than 10,000 rows answers 202 with an export job. */
  export(params: Record<string, QueryValue>): Observable<ExportOutcome> {
    return fetchExport(this.api, '/audit/export', params);
  }

  archives(): Observable<AuditArchive[]> {
    return this.api
      .get<AuditArchive[] | { data: AuditArchive[] }>('/audit/archives', OPTS)
      .pipe(map((r) => (Array.isArray(r) ? r : r.data)));
  }

  downloadArchive(id: string): Observable<HttpResponse<Blob>> {
    return this.api.getBlob(`/audit/archives/${id}/download`, OPTS);
  }
}
