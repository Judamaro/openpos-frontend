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
  /** Sub-entries (rendered as a group); the entry is hidden when none of them is visible. */
  children?: readonly NavItem[];
}

/** Permissions that grant access to at least one /admin section. */
export const ADMIN_PERMISSIONS: readonly string[] = [
  'settings.business.read',
  'users.read',
  'roles.read',
  'settings.branches.manage',
  'settings.payments.manage',
  'settings.security.manage',
  'settings.printing.manage',
  'integrations.api_keys.manage',
  'audit.read',
  'system.backups.manage',
  'system.data.export_all',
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
  {
    key: 'nav.catalog',
    icon: 'pi pi-tags',
    route: '/catalog',
    permission: null,
    children: [
      {
        key: 'nav.catalogProducts',
        icon: 'pi pi-tags',
        route: '/catalog/products',
        permission: 'catalog.read',
      },
      {
        key: 'nav.catalogCategories',
        icon: 'pi pi-sitemap',
        route: '/catalog/categories',
        permission: 'catalog.read',
      },
      {
        key: 'nav.catalogTaxes',
        icon: 'pi pi-percentage',
        route: '/catalog/taxes',
        permission: 'settings.taxes.manage',
      },
      {
        key: 'nav.catalogImport',
        icon: 'pi pi-upload',
        route: '/catalog/import',
        permission: 'catalog.import',
      },
    ],
  },
  {
    key: 'nav.inventory',
    icon: 'pi pi-box',
    route: '/inventory',
    permission: null,
    children: [
      {
        key: 'nav.inventoryStock',
        icon: 'pi pi-box',
        route: '/inventory/stock',
        permission: 'inventory.read',
      },
      {
        key: 'nav.inventoryAdjustments',
        icon: 'pi pi-sliders-h',
        route: '/inventory/adjustments',
        permission: 'inventory.read',
      },
      {
        key: 'nav.inventoryInitial',
        icon: 'pi pi-upload',
        route: '/inventory/initial-stock',
        permission: 'inventory.adjust',
      },
      {
        key: 'nav.inventoryAlerts',
        icon: 'pi pi-bell',
        route: '/inventory/alerts',
        permission: 'inventory.read',
      },
      {
        key: 'nav.inventoryDiscrepancies',
        icon: 'pi pi-exclamation-triangle',
        route: '/inventory/discrepancies',
        permission: 'inventory.read',
      },
      {
        key: 'nav.inventorySettings',
        icon: 'pi pi-cog',
        route: '/inventory/settings',
        permission: 'inventory.settings.update',
      },
    ],
  },
  { key: 'nav.customers', icon: 'pi pi-users', route: '/customers', permission: 'customers.read' },
  {
    key: 'nav.reports',
    icon: 'pi pi-chart-bar',
    route: '/reports',
    permission: null,
    children: [
      {
        key: 'nav.reportsSales',
        icon: 'pi pi-chart-bar',
        route: '/reports/sales',
        permission: 'reports.sales.read',
      },
      {
        key: 'nav.reportsPayments',
        icon: 'pi pi-credit-card',
        route: '/reports/payments',
        permission: 'reports.sales.read',
      },
      {
        key: 'nav.reportsCashDifferences',
        icon: 'pi pi-wallet',
        route: '/reports/cash-differences',
        permission: 'reports.cash.read',
      },
    ],
  },
  {
    key: 'nav.admin',
    icon: 'pi pi-cog',
    route: '/admin',
    permission: null,
    children: [
      {
        key: 'nav.adminHome',
        icon: 'pi pi-th-large',
        route: '/admin',
        permission: null,
        anyPermission: ADMIN_PERMISSIONS,
      },
      {
        key: 'nav.adminBusiness',
        icon: 'pi pi-building',
        route: '/admin/business',
        permission: 'settings.business.read',
      },
      {
        key: 'nav.adminUsers',
        icon: 'pi pi-users',
        route: '/admin/users',
        permission: 'users.read',
      },
      {
        key: 'nav.adminRoles',
        icon: 'pi pi-shield',
        route: '/admin/roles',
        permission: 'roles.read',
      },
      {
        key: 'nav.adminBranches',
        icon: 'pi pi-sitemap',
        route: '/admin/branches',
        permission: 'settings.branches.manage',
      },
      {
        key: 'nav.adminPayments',
        icon: 'pi pi-credit-card',
        route: '/admin/payment-methods',
        permission: 'settings.payments.manage',
      },
      {
        key: 'nav.adminSecurity',
        icon: 'pi pi-lock',
        route: '/admin/security',
        permission: 'settings.security.manage',
      },
      {
        key: 'nav.adminPrinting',
        icon: 'pi pi-print',
        route: '/admin/printing',
        permission: 'settings.printing.manage',
      },
      {
        key: 'nav.adminApiKeys',
        icon: 'pi pi-key',
        route: '/admin/api-keys',
        permission: 'integrations.api_keys.manage',
      },
      {
        key: 'nav.adminAudit',
        icon: 'pi pi-history',
        route: '/admin/audit',
        permission: 'audit.read',
      },
      {
        key: 'nav.adminBackups',
        icon: 'pi pi-database',
        route: '/admin/backups',
        permission: 'system.backups.manage',
      },
      {
        key: 'nav.adminExportAll',
        icon: 'pi pi-download',
        route: '/admin/export-all',
        permission: 'system.data.export_all',
      },
    ],
  },
];
