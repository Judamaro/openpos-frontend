// SPDX-License-Identifier: AGPL-3.0-or-later
import { Routes } from '@angular/router';
import {
  authGuard,
  mustChangePasswordGuard,
  setupGuard,
  setupPendingGuard,
} from '@core/auth/guards';
import { AuthLayoutComponent } from '@core/layout/auth-layout.component';
import { PosLayoutComponent } from '@core/layout/pos-layout.component';
import { ShellLayoutComponent } from '@core/layout/shell-layout.component';

export const routes: Routes = [
  {
    path: 'setup',
    component: AuthLayoutComponent,
    canActivate: [setupPendingGuard],
    data: { wide: true },
    children: [
      {
        path: '',
        loadChildren: () => import('./features/setup/setup.routes').then((m) => m.SETUP_ROUTES),
      },
    ],
  },
  {
    path: 'auth',
    component: AuthLayoutComponent,
    canActivate: [setupGuard],
    children: [
      {
        path: '',
        loadChildren: () => import('./features/auth/auth.routes').then((m) => m.AUTH_ROUTES),
      },
    ],
  },
  {
    path: 'pos',
    component: PosLayoutComponent,
    canActivate: [setupGuard, authGuard, mustChangePasswordGuard],
    children: [
      {
        path: '',
        loadChildren: () => import('./features/pos/pos.routes').then((m) => m.POS_ROUTES),
      },
    ],
  },
  {
    path: '',
    component: ShellLayoutComponent,
    canActivate: [setupGuard, authGuard, mustChangePasswordGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        loadChildren: () =>
          import('./features/dashboard/dashboard.routes').then((m) => m.DASHBOARD_ROUTES),
      },
      {
        path: 'cash',
        loadChildren: () => import('./features/cash/cash.routes').then((m) => m.CASH_ROUTES),
      },
      {
        path: 'sales',
        loadChildren: () =>
          import('./features/sales-history/sales-history.routes').then(
            (m) => m.SALES_HISTORY_ROUTES,
          ),
      },
      {
        path: 'catalog',
        loadChildren: () =>
          import('./features/catalog/catalog.routes').then((m) => m.CATALOG_ROUTES),
      },
      {
        path: 'inventory',
        loadChildren: () =>
          import('./features/inventory/inventory.routes').then((m) => m.INVENTORY_ROUTES),
      },
      {
        path: 'customers',
        loadChildren: () =>
          import('./features/customers/customers.routes').then((m) => m.CUSTOMERS_ROUTES),
      },
      {
        path: 'purchasing',
        loadChildren: () =>
          import('./features/purchasing/purchasing.routes').then((m) => m.PURCHASING_ROUTES),
      },
      {
        path: 'reports',
        loadChildren: () =>
          import('./features/reports/reports.routes').then((m) => m.REPORTS_ROUTES),
      },
      {
        path: 'admin',
        loadChildren: () => import('./features/admin/admin.routes').then((m) => m.ADMIN_ROUTES),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
