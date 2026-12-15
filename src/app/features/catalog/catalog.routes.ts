// SPDX-License-Identifier: AGPL-3.0-or-later
import { Routes } from '@angular/router';
import { permissionGuard } from '@core/auth/guards';

export const CATALOG_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'products' },
  {
    path: 'products',
    canActivate: [permissionGuard('catalog.read')],
    loadComponent: () => import('./pages/products.page').then((m) => m.ProductsPage),
  },
  {
    path: 'products/new',
    canActivate: [permissionGuard('catalog.products.create')],
    loadComponent: () => import('./pages/product-form.page').then((m) => m.ProductFormPage),
  },
  {
    path: 'products/:id',
    canActivate: [permissionGuard('catalog.read')],
    loadComponent: () => import('./pages/product-form.page').then((m) => m.ProductFormPage),
  },
  {
    path: 'categories',
    canActivate: [permissionGuard('catalog.read')],
    loadComponent: () => import('./pages/categories.page').then((m) => m.CategoriesPage),
  },
  {
    path: 'modifiers',
    canActivate: [permissionGuard('catalog.read')],
    loadComponent: () => import('./pages/modifiers.page').then((m) => m.ModifiersPage),
  },
  {
    path: 'taxes',
    canActivate: [permissionGuard('settings.taxes.manage')],
    loadComponent: () => import('./pages/taxes.page').then((m) => m.TaxesPage),
  },
  {
    path: 'import',
    canActivate: [permissionGuard('catalog.import')],
    loadComponent: () => import('./pages/import.page').then((m) => m.ImportPage),
  },
];
