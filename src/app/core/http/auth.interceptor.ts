// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  HttpErrorResponse,
  HttpHandlerFn,
  HttpInterceptorFn,
  HttpRequest,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { Observable, catchError, switchMap, throwError } from 'rxjs';
import { REQUEST_USER, SKIP_AUTH } from '@core/api/api-context';
import { isTransientError } from '@core/api/problem';
import { AuthStore } from '@core/auth/auth.store';

const PUBLIC_PATHS = ['/auth/login', '/auth/pin-login', '/auth/refresh', '/setup'];

const isPublic = (url: string): boolean => PUBLIC_PATHS.some((p) => url.includes(p));
const bearer = (req: HttpRequest<unknown>, token: string | null) =>
  token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;

/**
 * Attaches the Bearer token. On 401 (TOKEN_STALE or expired access) performs ONE shared `POST /auth/refresh`
 * and retries the request once; if the refresh is rejected the session is cleared and the user goes to /auth/login.
 * A transient refresh failure (offline, 429, 5xx) keeps the session: the request fails and a later one retries.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthStore);
  if (req.context.get(SKIP_AUTH) || isPublic(req.url)) return next(req);

  return next(bearer(req, auth.accessToken())).pipe(
    catchError((err: unknown) => {
      if (!(err instanceof HttpErrorResponse) || err.status !== 401) return throwError(() => err);
      // A used/expired/foreign X-Override-Token is a 401 too, but it is NOT a stale session: refreshing would only
      // replay the request (the token is already consumed) and could end in a logout.
      if ((err.error as { code?: string } | null)?.code === 'OVERRIDE_INVALID') {
        return throwError(() => err);
      }
      // Made for a user who is no longer signed in: it is not replayed on the new user's behalf.
      if (!sameUser(auth, req)) return throwError(() => err);
      if (!auth.refreshToken()) {
        auth.logoutAndRedirect();
        return throwError(() => err);
      }
      return retryAfterRefresh(auth, req, next, err);
    }),
  );
};

function retryAfterRefresh(
  auth: AuthStore,
  req: HttpRequest<unknown>,
  next: HttpHandlerFn,
  original: HttpErrorResponse,
): Observable<never> | ReturnType<HttpHandlerFn> {
  // Only a failure of the session that started the refresh ends it; a successor's session is left alone.
  const session = auth.refreshToken();
  return auth.refresh().pipe(
    catchError((e: unknown) => {
      if (!isTransientError(e) && auth.refreshToken() === session) auth.logoutAndRedirect();
      return throwError(() => original);
    }),
    switchMap((tokens) =>
      sameUser(auth, req) ? next(bearer(req, tokens.access_token)) : throwError(() => original),
    ),
  );
}

function sameUser(auth: AuthStore, req: HttpRequest<unknown>): boolean {
  const owner = req.context.get(REQUEST_USER);
  return !owner || auth.user()?.id === owner;
}
