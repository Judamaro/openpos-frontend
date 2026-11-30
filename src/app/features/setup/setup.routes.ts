// SPDX-License-Identifier: AGPL-3.0-or-later
import { Routes } from '@angular/router';

export const SETUP_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/setup-placeholder.page').then((m) => m.SetupPlaceholderPage),
  },
];
