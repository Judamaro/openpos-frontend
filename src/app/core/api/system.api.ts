// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of } from 'rxjs';
import { ApiClient } from './api-client';

/** `GET /system/version` (public: answers before setup and during maintenance). */
export interface SystemVersion {
  version: string;
  commit: string | null;
  api_version: string;
}

/** Short form of a commit hash, as the frontend shows its own. */
export function shortCommit(commit: string | null | undefined): string | null {
  return commit ? commit.slice(0, 7) : null;
}

@Injectable({ providedIn: 'root' })
export class SystemApi {
  private readonly api = inject(ApiClient);

  /**
   * The server version, or null when it cannot be read (the UI just omits it). Public endpoint: it skips the auth
   * interceptor so a 401 here can never end the session.
   */
  version(): Observable<SystemVersion | null> {
    return this.api
      .get<SystemVersion>('/system/version', { skipErrorToast: true, skipAuth: true })
      .pipe(
        map((v) => ({ ...v, commit: shortCommit(v.commit) })),
        catchError(() => of(null)),
      );
  }
}
