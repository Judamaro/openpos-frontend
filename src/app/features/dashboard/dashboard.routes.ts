// SPDX-License-Identifier: AGPL-3.0-or-later
import { Routes } from '@angular/router';

export const DASHBOARD_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/dashboard-placeholder.page').then((m) => m.DashboardPlaceholderPage),
  },
];
