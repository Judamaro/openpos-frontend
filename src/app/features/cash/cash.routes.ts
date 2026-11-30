// SPDX-License-Identifier: AGPL-3.0-or-later
import { Routes } from '@angular/router';

export const CASH_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./pages/cash-placeholder.page').then((m) => m.CashPlaceholderPage),
  },
];
