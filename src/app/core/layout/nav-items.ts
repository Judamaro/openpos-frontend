// SPDX-License-Identifier: AGPL-3.0-or-later
export interface NavItem {
  /** i18n key under `nav.*` */
  key: string;
  icon: string;
  route: string;
  /** Permission required to see the entry (null = always). Filtered with `AuthStore.hasPermission`. */
  permission: string | null;
  /** Alternative to `permission`: visible when the user has ANY of these. */
  anyPermission?: readonly string[];
}

/** Permissions that grant access to at least one /admin section. */
export const ADMIN_PERMISSIONS: readonly string[] = [
  'settings.business.read',
  'users.read',
  'roles.read',
  'settings.branches.manage',
  'settings.payments.manage',
  'settings.security.manage',
];

export const NAV_ITEMS: readonly NavItem[] = [
  {
    key: 'nav.dashboard',
    icon: 'pi pi-home',
    route: '/dashboard',
    permission: 'reports.dashboard.read',
  },
  { key: 'nav.pos', icon: 'pi pi-shopping-cart', route: '/pos', permission: 'sales.create' },
  { key: 'nav.cash', icon: 'pi pi-wallet', route: '/cash', permission: 'cash.session.read_own' },
  { key: 'nav.sales', icon: 'pi pi-receipt', route: '/sales', permission: 'sales.create' },
  { key: 'nav.catalog', icon: 'pi pi-tags', route: '/catalog', permission: 'catalog.read' },
  { key: 'nav.inventory', icon: 'pi pi-box', route: '/inventory', permission: 'inventory.read' },
  { key: 'nav.customers', icon: 'pi pi-users', route: '/customers', permission: 'customers.read' },
  {
    key: 'nav.reports',
    icon: 'pi pi-chart-bar',
    route: '/reports',
    permission: 'reports.sales.read',
  },
  {
    key: 'nav.admin',
    icon: 'pi pi-cog',
    route: '/admin',
    permission: null,
    anyPermission: ADMIN_PERMISSIONS,
  },
];
