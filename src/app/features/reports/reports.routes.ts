// SPDX-License-Identifier: AGPL-3.0-or-later
import { Routes } from '@angular/router';

export const REPORTS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/reports-placeholder.page').then((m) => m.ReportsPlaceholderPage),
  },
];
