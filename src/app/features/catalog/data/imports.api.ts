// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { CursorPage } from '@core/api/pagination';
import { ImportJob, ImportRow, ImportRowStatus, ImportUploadOptions } from './models';

const OPTS = { skipErrorToast: true };

/** Same limit as the backend (`ImportLimits.MaxBytes`). */
export const IMPORT_MAX_BYTES = 20 * 1024 * 1024;

/** Client-side file check mirroring the backend code (`FILE_TOO_LARGE`); `null` = ok. */
export function validateImportFile(file: { size: number }): 'FILE_TOO_LARGE' | null {
  return file.size > IMPORT_MAX_BYTES ? 'FILE_TOO_LARGE' : null;
}

/** CAT-03: two-phase product CSV import (upload+validate, then apply). */
@Injectable({ providedIn: 'root' })
export class ImportsApi {
  private readonly api = inject(ApiClient);

  upload(file: File, o: ImportUploadOptions): Observable<ImportJob> {
    const form = new FormData();
    form.append('file', file, file.name);
    form.append('mode', o.mode);
    form.append('delimiter', o.delimiter);
    form.append('skip_invalid', String(o.skipInvalid));
    form.append('create_missing_categories', String(o.createMissingCategories));
    return this.api.upload<ImportJob>('/imports/products', form, OPTS);
  }
  get(id: string): Observable<ImportJob> {
    return this.api.get<ImportJob>(`/imports/${id}`, OPTS);
  }
  apply(id: string): Observable<ImportJob> {
    return this.api.post<ImportJob>(`/imports/${id}/apply`, null, OPTS);
  }
  /** Row-by-row validation result, keyset-paged; only until the job is applied. */
  rows(
    id: string,
    q: { status?: ImportRowStatus | null; cursor?: string | null; limit?: number },
  ): Observable<CursorPage<ImportRow>> {
    return this.api.get<CursorPage<ImportRow>>(`/imports/${id}/rows`, {
      ...OPTS,
      params: { status: q.status, cursor: q.cursor, limit: q.limit },
    });
  }
  errorsCsv(id: string): Observable<HttpResponse<Blob>> {
    return this.api.getBlob(`/imports/${id}/errors.csv`, OPTS);
  }
  template(): Observable<HttpResponse<Blob>> {
    return this.api.getBlob('/imports/templates/products.csv', OPTS);
  }
}
