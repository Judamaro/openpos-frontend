// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { ExportJob } from './export.models';

/** `/exports/{job}` (state) and `/exports/{job}/download` (file). Errors are handled by the caller (no toast). */
@Injectable({ providedIn: 'root' })
export class ExportsApi {
  private readonly api = inject(ApiClient);

  get(jobId: string): Observable<ExportJob> {
    return this.api.get<ExportJob>(`/exports/${jobId}`, { skipErrorToast: true });
  }

  /** 409 EXPORT_NOT_READY while building, 410 EXPORT_EXPIRED after 24 hours. */
  download(jobId: string): Observable<HttpResponse<Blob>> {
    return this.api.getBlob(`/exports/${jobId}/download`, { skipErrorToast: true });
  }
}
