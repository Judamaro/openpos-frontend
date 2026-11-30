// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { CreateRoleRequest, PermissionInfo, Role, UpdateRoleRequest } from './models';

const OPTS = { skipErrorToast: true };

@Injectable({ providedIn: 'root' })
export class RolesApi {
  private readonly api = inject(ApiClient);

  list(): Observable<Role[]> {
    return this.api.get<{ data: Role[] }>('/roles', OPTS).pipe(map((r) => r.data));
  }

  permissions(): Observable<PermissionInfo[]> {
    return this.api.get<{ data: PermissionInfo[] }>('/permissions', OPTS).pipe(map((r) => r.data));
  }

  create(body: CreateRoleRequest): Observable<Role> {
    return this.api.post<Role>('/roles', body, OPTS);
  }

  update(id: string, body: UpdateRoleRequest, version: number): Observable<Role> {
    return this.api.patch<Role>(`/roles/${id}`, body, { version, ...OPTS });
  }

  delete(id: string): Observable<void> {
    return this.api.delete<void>(`/roles/${id}`, OPTS);
  }
}
