// SPDX-License-Identifier: AGPL-3.0-or-later
import { Routes } from '@angular/router';

export const CUSTOMERS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/customers-placeholder.page').then((m) => m.CustomersPlaceholderPage),
  },
];
