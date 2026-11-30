// SPDX-License-Identifier: AGPL-3.0-or-later
import { Routes } from '@angular/router';

export const ADMIN_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/admin-placeholder.page').then((m) => m.AdminPlaceholderPage),
  },
];
