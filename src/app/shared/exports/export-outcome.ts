// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpResponse } from '@angular/common/http';
import { Observable, from, map, switchMap } from 'rxjs';
import { ApiClient, QueryValue } from '@core/api/api-client';
import { ExportAccepted } from './export.models';

/** A file export endpoint answers 200 with the file or 202 with a job to follow (`ExportJobPoller`). */
export type ExportOutcome =
  { kind: 'file'; response: HttpResponse<Blob> } | { kind: 'job'; jobId: string };

export function parseAcceptedBody(text: string): ExportAccepted {
  const body = JSON.parse(text) as Partial<ExportAccepted>;
  if (!body.job_id) throw new Error('202 without job_id');
  return body as ExportAccepted;
}

/** GETs an export endpoint as a blob and classifies the answer (200 file / 202 job). */
export function fetchExport(
  api: ApiClient,
  path: string,
  params: Record<string, QueryValue>,
): Observable<ExportOutcome> {
  return api.getBlob(path, { params, skipErrorToast: true }).pipe(
    switchMap((response) => {
      if (response.status !== 202) {
        return from(Promise.resolve<ExportOutcome>({ kind: 'file', response }));
      }
      return from((response.body ?? new Blob()).text()).pipe(
        map((text): ExportOutcome => ({ kind: 'job', jobId: parseAcceptedBody(text).job_id })),
      );
    }),
  );
}
