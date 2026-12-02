// SPDX-License-Identifier: AGPL-3.0-or-later
import { Routes } from '@angular/router';
import { provideEchartsCore } from 'ngx-echarts';
import { echarts } from './data/echarts';

export const DASHBOARD_ROUTES: Routes = [
  {
    path: '',
    providers: [provideEchartsCore({ echarts })],
    loadComponent: () => import('./pages/dashboard.page').then((m) => m.DashboardPage),
  },
];
