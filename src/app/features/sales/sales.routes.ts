// SPDX-License-Identifier: AGPL-3.0-or-later
import { Routes } from '@angular/router';

export const SALES_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/sales-placeholder.page').then((m) => m.SalesPlaceholderPage),
  },
];
