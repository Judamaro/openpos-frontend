// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { ExportAccepted } from '@shared/exports/export.models';
import { ExportAllBody } from './platform.models';

/** OSS-05: `POST /system/export-all` (permission `system.data.export_all`) -> 202 with a job; the file is `/exports/{job}/download`. */
@Injectable({ providedIn: 'root' })
export class ExportAllApi {
  private readonly api = inject(ApiClient);

  start(password?: string): Observable<ExportAccepted> {
    const body: ExportAllBody = password ? { password } : {};
    return this.api.post<ExportAccepted>('/system/export-all', body, { skipErrorToast: true });
  }
}
