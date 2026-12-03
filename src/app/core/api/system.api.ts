// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, tap } from 'rxjs';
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

const CACHE_KEY = 'openpos.serverVersion';

function readCached(): SystemVersion | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as SystemVersion) : null;
  } catch {
    return null;
  }
}

function writeCached(v: SystemVersion): void {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify(v));
  } catch {
    /* ignore */
  }
}

@Injectable({ providedIn: 'root' })
export class SystemApi {
  private readonly api = inject(ApiClient);

  /**
   * The server version, or null when it cannot be read (the UI just omits it). Public endpoint: it skips the auth
   * interceptor so a 401 here can never end the session.
   */
  version(): Observable<SystemVersion | null> {
    // Cached for the tab: the endpoint is public and shares the per-IP limit with sign-in and refresh, so a full
    // reload must not spend a request on a display-only value.
    const cached = readCached();
    if (cached) return of(cached);
    return this.api
      .get<SystemVersion>('/system/version', { skipErrorToast: true, skipAuth: true })
      .pipe(
        map((v) => ({ ...v, commit: shortCommit(v.commit) })),
        tap(writeCached),
        catchError(() => of(null)),
      );
  }
}
