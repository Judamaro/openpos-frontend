// SPDX-License-Identifier: AGPL-3.0-or-later
import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { SetupStatusService } from '@core/setup/setup-status.service';
import { TerminalStore } from '@core/terminal/terminal.store';
import { AuthStore } from './auth.store';
import { landingUrl } from './landing';
import { SessionService } from './session.service';

/** Requires a session. Unauthenticated users go to the PIN screen (paired terminal) or login, keeping the return URL. */
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthStore);
  if (auth.isAuthenticated()) return true;
  const returnUrl = state.url && state.url !== '/' ? state.url : undefined;
  return inject(Router).createUrlTree([inject(SessionService).loginUrl()], {
    queryParams: returnUrl ? { returnUrl } : {},
  });
};

/** A user that must change the password can only reach /auth/change-password (SEG-03). */
export const mustChangePasswordGuard: CanActivateFn = () => {
  const auth = inject(AuthStore);
  return auth.isAuthenticated() && auth.mustChangePassword()
    ? inject(Router).createUrlTree(['/auth/change-password'])
    : true;
};

/** Auth pages (login, PIN) for signed-out users; signed-in users go to their landing page. */
export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthStore);
  if (!auth.isAuthenticated()) return true;
  const router = inject(Router);
  return router.createUrlTree([
    auth.mustChangePassword() ? '/auth/change-password' : landingUrl(auth),
  ]);
};

/** The PIN screen only exists on a paired terminal. */
export const pairedGuard: CanActivateFn = () =>
  inject(TerminalStore).isPaired() ? true : inject(Router).createUrlTree(['/auth/login']);

/** Requires a given permission. */
export const permissionGuard =
  (permission: string): CanActivateFn =>
  () => {
    const auth = inject(AuthStore);
    return auth.hasPermission(permission) ? true : inject(Router).createUrlTree(['/dashboard']);
  };

/** Everything but /setup requires a completed installation: pending -> /setup. */
export const setupGuard: CanActivateFn = async () => {
  const router = inject(Router);
  const completed = await inject(SetupStatusService).ensure();
  return completed ? true : router.createUrlTree(['/setup']);
};

/** /setup itself: a completed installation goes to login. */
export const setupPendingGuard: CanActivateFn = async () => {
  const router = inject(Router);
  const completed = await inject(SetupStatusService).ensure();
  return completed ? router.createUrlTree(['/auth/login']) : true;
};
