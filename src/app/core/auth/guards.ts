// SPDX-License-Identifier: AGPL-3.0-or-later
import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthStore } from './auth.store';

/** Requires a session (F1 will also restore the session from the refresh token and handle must_change_password). */
export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthStore);
  return auth.isAuthenticated() ? true : inject(Router).createUrlTree(['/auth/login']);
};

/** Requires a given permission. */
export const permissionGuard =
  (permission: string): CanActivateFn =>
  () => {
    const auth = inject(AuthStore);
    return auth.hasPermission(permission) ? true : inject(Router).createUrlTree(['/dashboard']);
  };

/** F1: query `GET /setup/status` and redirect to /setup when the installation is pending. */
export const setupGuard: CanActivateFn = () => true;
