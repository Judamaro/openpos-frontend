// SPDX-License-Identifier: AGPL-3.0-or-later
import { Routes } from '@angular/router';

export const INVENTORY_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/inventory-placeholder.page').then((m) => m.InventoryPlaceholderPage),
  },
];
