// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { CursorPage } from '@core/api/pagination';
import {
  Backup,
  BackupSettings,
  BackupSettingsBody,
  RestoreBackupBody,
  RestoreResult,
} from './platform.models';
import { RESTORE_PHRASE } from './restore-guard';

const OPTS = { skipErrorToast: true } as const;

/** SEG-02: every endpoint needs the sensitive permission `system.backups.manage`. */
@Injectable({ providedIn: 'root' })
export class BackupsApi {
  private readonly api = inject(ApiClient);

  list(
    cursor: string | null,
    limit = 25,
    sort: string | null = null,
  ): Observable<CursorPage<Backup>> {
    return this.api.get<CursorPage<Backup>>('/backups', {
      params: { cursor, limit, sort },
      ...OPTS,
    });
  }

  /** 201; 409 BACKUP_IN_PROGRESS / BACKUP_NOT_CONFIGURED. */
  create(): Observable<Backup> {
    return this.api.post<Backup>('/backups', null, OPTS);
  }

  download(id: string): Observable<HttpResponse<Blob>> {
    return this.api.getBlob(`/backups/${id}/download`, OPTS);
  }

  /** Needs the current password of the administrator; the phrase on the wire is always `RESTAURAR`. */
  restore(id: string, password: string): Observable<RestoreResult> {
    const body: RestoreBackupBody = { password, confirmation: RESTORE_PHRASE };
    return this.api.post<RestoreResult>(`/backups/${id}/restore`, body, OPTS);
  }

  settings(): Observable<BackupSettings> {
    return this.api.get<BackupSettings>('/settings/backups', OPTS);
  }

  saveSettings(body: BackupSettingsBody, version: number): Observable<BackupSettings> {
    return this.api.put<BackupSettings>('/settings/backups', body, { version, ...OPTS });
  }
}
