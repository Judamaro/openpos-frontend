// SPDX-License-Identifier: AGPL-3.0-or-later
import { inject } from '@angular/core';
import { Routes } from '@angular/router';
import { authGuard, guestGuard, pairedGuard } from '@core/auth/guards';
import { TerminalStore } from '@core/terminal/terminal.store';

const home = () => (inject(TerminalStore).isPaired() ? 'pin' : 'login');

/** Mounted at `/auth` (AuthLayout). Default: PIN on a paired terminal, password login otherwise. */
export const AUTH_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: home },
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'pin',
    canActivate: [pairedGuard, guestGuard],
    loadComponent: () => import('./pages/pin.page').then((m) => m.PinPage),
  },
  {
    path: 'change-password',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/change-password.page').then((m) => m.ChangePasswordPage),
  },
  {
    path: 'pair',
    loadComponent: () => import('./pages/pair.page').then((m) => m.PairPage),
  },
  { path: '**', redirectTo: home },
];
