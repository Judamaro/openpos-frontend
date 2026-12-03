// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { SKIP_ERROR_TOAST } from '@core/api/api-context';
import { ApiError } from '@core/api/problem';
import { isInvalidCursor } from '@core/api/pagination';

/** Replaces a Blob error body (JSON problem) with the parsed object; any other error passes through. */
function parseBlobProblem(err: unknown) {
  if (!(err instanceof HttpErrorResponse) || !(err.error instanceof Blob)) {
    return throwError(() => err);
  }
  return from(err.error.text()).pipe(
    switchMap((text) => {
      let body: unknown = text;
      try {
        body = JSON.parse(text);
      } catch {
        /* not JSON: keep the text */
      }
      return throwError(
        () =>
          new HttpErrorResponse({
            error: body,
            headers: err.headers,
            status: err.status,
            statusText: err.statusText,
            url: err.url ?? undefined,
          }),
      );
    }),
  );
}

/**
 * Outermost interceptor: normalises failures to `ApiError`, handles global conditions
 * (423 SETUP_REQUIRED -> /setup, 503 maintenance) and shows a toast for everything else unless opted out.
 */
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const router = inject(Router);
  const toast = inject(MessageService);
  const i18n = inject(TranslocoService);

  return next(req).pipe(
    // A failed `responseType: 'blob'` request carries its problem+json inside a Blob: read it first.
    catchError((err: unknown) => parseBlobProblem(err)),
    catchError((err: unknown) => {
      if (!(err instanceof HttpErrorResponse)) return throwError(() => err);
      const apiError = ApiError.from(err);

      if (err.status === 423 && apiError.code === 'SETUP_REQUIRED') {
        if (!router.url.startsWith('/setup')) void router.navigateByUrl('/setup');
        return throwError(() => apiError);
      }
      if (err.status === 403 && apiError.problem.detail === 'PASSWORD_CHANGE_REQUIRED') {
        if (!router.url.startsWith('/auth/change-password'))
          void router.navigateByUrl('/auth/change-password');
        return throwError(() => apiError);
      }
      if (err.status === 503) {
        toast.add({
          severity: 'warn',
          summary: i18n.translate('errors.maintenance.title'),
          detail: i18n.translate('errors.maintenance.detail'),
          life: 8000,
        });
        return throwError(() => apiError);
      }
      // 401 is owned by the auth interceptor / login screens; callers can opt out of the generic toast. An invalid
      // cursor is recovered by the list itself (`CursorList` reloads from the first page).
      if (err.status !== 401 && !req.context.get(SKIP_ERROR_TOAST) && !isInvalidCursor(apiError)) {
        const network = err.status === 0;
        toast.add({
          severity: 'error',
          summary: network
            ? i18n.translate('errors.network.title')
            : (apiError.problem.title ?? i18n.translate('errors.generic.title')),
          detail: network ? i18n.translate('errors.network.detail') : apiError.problem.detail,
          life: 6000,
        });
      }
      return throwError(() => apiError);
    }),
  );
};
