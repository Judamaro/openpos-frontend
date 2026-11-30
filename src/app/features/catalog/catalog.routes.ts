// SPDX-License-Identifier: AGPL-3.0-or-later
import { Routes } from '@angular/router';

export const CATALOG_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/catalog-placeholder.page').then((m) => m.CatalogPlaceholderPage),
  },
];
