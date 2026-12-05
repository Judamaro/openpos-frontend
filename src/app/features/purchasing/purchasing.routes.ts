// SPDX-License-Identifier: AGPL-3.0-or-later
import { Routes } from '@angular/router';
import { permissionGuard } from '@core/auth/guards';

/** COM-01..03: purchasing. COM-01 suppliers and the variants they sell. */
export const PURCHASING_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'suppliers' },
  {
    path: 'suppliers',
    canActivate: [permissionGuard('purchasing.suppliers.read')],
    loadComponent: () => import('./pages/suppliers-list.page').then((m) => m.SuppliersListPage),
  },
  {
    path: 'suppliers/:id',
    canActivate: [permissionGuard('purchasing.suppliers.read')],
    loadComponent: () => import('./pages/supplier-detail.page').then((m) => m.SupplierDetailPage),
  },
];
