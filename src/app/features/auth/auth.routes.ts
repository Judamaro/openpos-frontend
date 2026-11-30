// SPDX-License-Identifier: AGPL-3.0-or-later
import { Routes } from '@angular/router';

/** F1 replaces the catch-all with `login`, `pin`, `change-password` and `pair` pages. */
export const AUTH_ROUTES: Routes = [
  {
    path: '**',
    loadComponent: () => import('./pages/auth-placeholder.page').then((m) => m.AuthPlaceholderPage),
  },
];
