// SPDX-License-Identifier: AGPL-3.0-or-later
import { Routes } from '@angular/router';
import { permissionGuard } from '@core/auth/guards';

/** CLI-01/02: customer search, detail, purchase history, data export and anonymization. */
export const CUSTOMERS_ROUTES: Routes = [
  {
    path: '',
    canActivate: [permissionGuard('customers.read')],
    loadComponent: () => import('./pages/customers-list.page').then((m) => m.CustomersListPage),
  },
  {
    path: ':id',
    canActivate: [permissionGuard('customers.read')],
    loadComponent: () => import('./pages/customer-detail.page').then((m) => m.CustomerDetailPage),
  },
];
