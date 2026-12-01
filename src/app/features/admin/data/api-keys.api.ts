// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { ApiKey, CreateApiKeyBody, CreatedApiKey, UpdateApiKeyBody } from './platform.models';

const OPTS = { skipErrorToast: true } as const;

/** API-01: `/api-keys` (permission `integrations.api_keys.manage`). The secret is only in the create response. */
@Injectable({ providedIn: 'root' })
export class ApiKeysApi {
  private readonly api = inject(ApiClient);

  list(userId?: string): Observable<ApiKey[]> {
    return this.api
      .get<{ data: ApiKey[] }>('/api-keys', { params: { user_id: userId }, ...OPTS })
      .pipe(map((r) => r.data));
  }

  create(body: CreateApiKeyBody): Observable<CreatedApiKey> {
    return this.api.post<CreatedApiKey>('/api-keys', body, OPTS);
  }

  update(id: string, body: UpdateApiKeyBody, version: number): Observable<ApiKey> {
    return this.api.patch<ApiKey>(`/api-keys/${id}`, body, { version, ...OPTS });
  }

  revoke(id: string): Observable<ApiKey> {
    return this.api.post<ApiKey>(`/api-keys/${id}/revoke`, null, OPTS);
  }
}
