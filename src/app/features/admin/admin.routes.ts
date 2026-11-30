// SPDX-License-Identifier: AGPL-3.0-or-later
import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { AuthStore } from '@core/auth/auth.store';
import { permissionGuard } from '@core/auth/guards';
import { ADMIN_PERMISSIONS } from '@core/layout/nav-items';

/** /admin landing: any admin permission is enough. */
const anyAdminGuard: CanActivateFn = () =>
  inject(AuthStore).hasAnyPermission(ADMIN_PERMISSIONS)
    ? true
    : inject(Router).createUrlTree(['/dashboard']);

export const ADMIN_ROUTES: Routes = [
  {
    path: '',
    canActivate: [anyAdminGuard],
    loadComponent: () => import('./pages/admin-home.page').then((m) => m.AdminHomePage),
  },
  {
    path: 'business',
    canActivate: [permissionGuard('settings.business.read')],
    loadComponent: () => import('./pages/business.page').then((m) => m.BusinessPage),
  },
  {
    path: 'users',
    canActivate: [permissionGuard('users.read')],
    loadComponent: () => import('./pages/users.page').then((m) => m.UsersPage),
  },
  {
    path: 'roles',
    canActivate: [permissionGuard('roles.read')],
    loadComponent: () => import('./pages/roles.page').then((m) => m.RolesPage),
  },
  {
    path: 'branches',
    canActivate: [permissionGuard('settings.branches.manage')],
    loadComponent: () => import('./pages/branches.page').then((m) => m.BranchesPage),
  },
  {
    path: 'payment-methods',
    canActivate: [permissionGuard('settings.payments.manage')],
    loadComponent: () => import('./pages/payment-methods.page').then((m) => m.PaymentMethodsPage),
  },
  {
    path: 'security',
    canActivate: [permissionGuard('settings.security.manage')],
    loadComponent: () => import('./pages/security.page').then((m) => m.SecurityPage),
  },
];
