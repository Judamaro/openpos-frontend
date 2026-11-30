// SPDX-License-Identifier: AGPL-3.0-or-later
import { Routes } from '@angular/router';

export const POS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./pages/pos-placeholder.page').then((m) => m.PosPlaceholderPage),
  },
];
