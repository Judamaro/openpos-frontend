// SPDX-License-Identifier: AGPL-3.0-or-later
import { Routes } from '@angular/router';
import { permissionGuard } from '@core/auth/guards';

/** Search, detail, reprint and void of sales (the backend requires `sales.create` for every /sales read). */
export const SALES_HISTORY_ROUTES: Routes = [
  {
    path: '',
    canActivate: [permissionGuard('sales.create')],
    loadComponent: () => import('./pages/sales-list.page').then((m) => m.SalesListPage),
  },
  {
    path: ':id',
    canActivate: [permissionGuard('sales.create')],
    loadComponent: () => import('./pages/sale-detail.page').then((m) => m.SaleDetailPage),
  },
];
