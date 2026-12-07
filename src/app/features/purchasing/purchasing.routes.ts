// SPDX-License-Identifier: AGPL-3.0-or-later
import { Routes } from '@angular/router';
import { permissionGuard } from '@core/auth/guards';

/** COM-01..03: suppliers and the variants they sell, purchase orders and goods receipts. */
export const PURCHASING_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'suppliers' },
  {
    path: 'suppliers',
    canActivate: [permissionGuard('purchasing.suppliers.read')],
    loadComponent: () => import('./pages/suppliers-list.page').then((m) => m.SuppliersListPage),
  },
  {
    path: 'suppliers/:id',
    canActivate: [permissionGuard('purchasing.suppliers.read')],
    loadComponent: () => import('./pages/supplier-detail.page').then((m) => m.SupplierDetailPage),
  },
  {
    path: 'orders',
    canActivate: [permissionGuard('purchasing.suppliers.read')],
    loadComponent: () =>
      import('./pages/purchase-orders-list.page').then((m) => m.PurchaseOrdersListPage),
  },
  {
    path: 'orders/new',
    canActivate: [permissionGuard('purchasing.orders.manage')],
    loadComponent: () =>
      import('./pages/purchase-order-form.page').then((m) => m.PurchaseOrderFormPage),
  },
  {
    path: 'orders/:id',
    canActivate: [permissionGuard('purchasing.suppliers.read')],
    loadComponent: () =>
      import('./pages/purchase-order-detail.page').then((m) => m.PurchaseOrderDetailPage),
  },
  {
    path: 'orders/:id/edit',
    canActivate: [permissionGuard('purchasing.orders.manage')],
    loadComponent: () =>
      import('./pages/purchase-order-form.page').then((m) => m.PurchaseOrderFormPage),
  },
  {
    path: 'receipts',
    canActivate: [permissionGuard('purchasing.suppliers.read')],
    loadComponent: () =>
      import('./pages/goods-receipts-list.page').then((m) => m.GoodsReceiptsListPage),
  },
  {
    path: 'receipts/new',
    canActivate: [permissionGuard('purchasing.receipts.direct')],
    loadComponent: () =>
      import('./pages/goods-receipt-form.page').then((m) => m.GoodsReceiptFormPage),
  },
  {
    path: 'receipts/:id',
    canActivate: [permissionGuard('purchasing.suppliers.read')],
    loadComponent: () =>
      import('./pages/goods-receipt-detail.page').then((m) => m.GoodsReceiptDetailPage),
  },
];
