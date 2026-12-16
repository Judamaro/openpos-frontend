// SPDX-License-Identifier: AGPL-3.0-or-later
import { Routes } from '@angular/router';
import { permissionGuard } from '@core/auth/guards';

export const INVENTORY_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'stock' },
  {
    path: 'stock',
    canActivate: [permissionGuard('inventory.read')],
    loadComponent: () => import('./pages/stock.page').then((m) => m.StockPage),
  },
  {
    path: 'adjustments',
    canActivate: [permissionGuard('inventory.read')],
    loadComponent: () => import('./pages/adjustments.page').then((m) => m.AdjustmentsPage),
  },
  {
    path: 'adjustments/new',
    canActivate: [permissionGuard('inventory.adjust')],
    loadComponent: () => import('./pages/adjustment-form.page').then((m) => m.AdjustmentFormPage),
  },
  {
    path: 'adjustments/:id',
    canActivate: [permissionGuard('inventory.read')],
    loadComponent: () =>
      import('./pages/adjustment-detail.page').then((m) => m.AdjustmentDetailPage),
  },
  {
    path: 'counts',
    canActivate: [permissionGuard('inventory.read')],
    loadComponent: () => import('./pages/stock-counts.page').then((m) => m.StockCountsPage),
  },
  {
    path: 'counts/:id',
    canActivate: [permissionGuard('inventory.read')],
    loadComponent: () =>
      import('./pages/stock-count-detail.page').then((m) => m.StockCountDetailPage),
  },
  {
    path: 'initial-stock',
    canActivate: [permissionGuard('inventory.adjust')],
    loadComponent: () => import('./pages/initial-stock.page').then((m) => m.InitialStockPage),
  },
  {
    path: 'alerts',
    canActivate: [permissionGuard('inventory.read')],
    loadComponent: () => import('./pages/alerts.page').then((m) => m.AlertsPage),
  },
  {
    path: 'discrepancies',
    canActivate: [permissionGuard('inventory.read')],
    loadComponent: () => import('./pages/discrepancies.page').then((m) => m.DiscrepanciesPage),
  },
  {
    path: 'settings',
    canActivate: [permissionGuard('inventory.settings.update')],
    loadComponent: () => import('./pages/settings.page').then((m) => m.InventorySettingsPage),
  },
];
