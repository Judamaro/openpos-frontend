// SPDX-License-Identifier: AGPL-3.0-or-later
import { Routes } from '@angular/router';
import { permissionGuard } from '@core/auth/guards';

export const CASH_ROUTES: Routes = [
  {
    path: '',
    pathMatch: 'full',
    canActivate: [permissionGuard('cash.session.read_own')],
    loadComponent: () => import('./pages/cash.page').then((m) => m.CashPage),
  },
  {
    path: 'sessions/:id/z-report',
    canActivate: [permissionGuard('cash.session.read_own')],
    loadComponent: () => import('./pages/z-report.page').then((m) => m.ZReportPage),
  },
];
