// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { CursorPage } from '@core/api/pagination';
import {
  AdminUser,
  CreateUserRequest,
  PasswordReset,
  RoleAssignmentInput,
  UserStatus,
} from './models';

export interface UserListQuery {
  q?: string;
  status?: UserStatus | null;
  cursor?: string | null;
  limit?: number;
  /** `?sort=` (username, full_name, created_at). */
  sort?: string | null;
}

const OPTS = { skipErrorToast: true };

@Injectable({ providedIn: 'root' })
export class UsersApi {
  private readonly api = inject(ApiClient);

  list(q: UserListQuery): Observable<CursorPage<AdminUser>> {
    return this.api.get<CursorPage<AdminUser>>('/users', {
      params: {
        q: q.q,
        'filter[status]': q.status?.toLowerCase(),
        cursor: q.cursor,
        limit: q.limit ?? 25,
        sort: q.sort,
      },
      skipErrorToast: true,
    });
  }

  get(id: string): Observable<AdminUser> {
    return this.api.get<AdminUser>(`/users/${id}`, OPTS);
  }

  create(body: CreateUserRequest): Observable<AdminUser> {
    return this.api.post<AdminUser>('/users', body, OPTS);
  }

  update(
    id: string,
    patch: { full_name?: string; email?: string },
    version: number,
  ): Observable<AdminUser> {
    return this.api.patch<AdminUser>(`/users/${id}`, patch, { version, ...OPTS });
  }

  setRoles(id: string, roles: RoleAssignmentInput[], version: number): Observable<AdminUser> {
    return this.api.put<AdminUser>(`/users/${id}/roles`, { roles }, { version, ...OPTS });
  }

  disable(id: string): Observable<AdminUser> {
    return this.api.post<AdminUser>(`/users/${id}/disable`, null, OPTS);
  }

  enable(id: string): Observable<AdminUser> {
    return this.api.post<AdminUser>(`/users/${id}/enable`, null, OPTS);
  }

  /** Without `password` the backend generates a temporary one (returned once). */
  resetPassword(id: string, password?: string): Observable<PasswordReset> {
    return this.api.post<PasswordReset>(
      `/users/${id}/reset-password`,
      password ? { password } : {},
      OPTS,
    );
  }

  /** `pin: null` clears the PIN. */
  resetPin(id: string, pin: string | null): Observable<AdminUser> {
    return this.api.post<AdminUser>(`/users/${id}/reset-pin`, { pin }, OPTS);
  }

  unlock(id: string): Observable<AdminUser> {
    return this.api.post<AdminUser>(`/users/${id}/unlock`, null, OPTS);
  }
}
