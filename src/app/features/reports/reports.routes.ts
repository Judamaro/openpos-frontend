// SPDX-License-Identifier: AGPL-3.0-or-later
import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { AuthStore } from '@core/auth/auth.store';
import { permissionGuard } from '@core/auth/guards';

/** /reports -> the first report the user may open (nobody else sees this section). */
const reportsIndexGuard: CanActivateFn = () => {
  const auth = inject(AuthStore);
  const router = inject(Router);
  if (auth.hasPermission('reports.sales.read')) return router.createUrlTree(['/reports/sales']);
  if (auth.hasPermission('reports.cash.read'))
    return router.createUrlTree(['/reports/cash-differences']);
  return router.createUrlTree(['/dashboard']);
};

export const REPORTS_ROUTES: Routes = [
  { path: '', pathMatch: 'full', canActivate: [reportsIndexGuard], children: [] },
  {
    path: 'sales',
    canActivate: [permissionGuard('reports.sales.read')],
    data: { kind: 'sales' },
    loadComponent: () => import('./pages/report.page').then((m) => m.ReportPage),
  },
  {
    path: 'payments',
    canActivate: [permissionGuard('reports.sales.read')],
    data: { kind: 'payments' },
    loadComponent: () => import('./pages/report.page').then((m) => m.ReportPage),
  },
  {
    path: 'cash-differences',
    canActivate: [permissionGuard('reports.cash.read')],
    loadComponent: () => import('./pages/cash-differences.page').then((m) => m.CashDifferencesPage),
  },
];
