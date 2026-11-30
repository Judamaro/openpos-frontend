// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { catchError, throwError } from 'rxjs';
import { SKIP_ERROR_TOAST } from '@core/api/api-context';
import { ApiError } from '@core/api/problem';

/**
 * Outermost interceptor: normalises failures to `ApiError`, handles global conditions
 * (423 SETUP_REQUIRED -> /setup, 503 maintenance) and shows a toast for everything else unless opted out.
 */
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const router = inject(Router);
  const toast = inject(MessageService);
  const i18n = inject(TranslocoService);

  return next(req).pipe(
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
      // 401 is owned by the auth interceptor / login screens; callers can opt out of the generic toast.
      if (err.status !== 401 && !req.context.get(SKIP_ERROR_TOAST)) {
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
