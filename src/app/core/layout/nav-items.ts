// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  lucideBell,
  lucideBoxes,
  lucideBuilding2,
  lucideChartBar,
  lucideChartColumn,
  lucideChevronDown,
  lucideClipboardCheck,
  lucideClipboardList,
  lucideCreditCard,
  lucideDatabaseBackup,
  lucideDownload,
  lucideFileUp,
  lucideFolderTree,
  lucideHistory,
  lucideKeyRound,
  lucideLayoutDashboard,
  lucideLayoutGrid,
  lucideListPlus,
  lucideLock,
  lucideNetwork,
  lucidePackage,
  lucidePackageCheck,
  lucidePackagePlus,
  lucidePercent,
  lucidePrinter,
  lucideReceipt,
  lucideScale,
  lucideSettings,
  lucideShieldCheck,
  lucideShoppingCart,
  lucideSlidersHorizontal,
  lucideTag,
  lucideTags,
  lucideTriangleAlert,
  lucideTruck,
  lucideUsers,
  lucideWallet,
} from '@ng-icons/lucide';

export interface NavItem {
  /** i18n key under `nav.*` */
  key: string;
  /** Ng Icons name (Lucide set), registered in `NAV_ICONS`. */
  icon: string;
  route: string;
  /** Permission required to see the entry (null = always). Filtered with `AuthStore.hasPermission`. */
  permission: string | null;
  /** Alternative to `permission`: visible when the user has ANY of these. */
  anyPermission?: readonly string[];
  /** Sub-entries (rendered as a group); the entry is hidden when none of them is visible. */
  children?: readonly NavItem[];
}

/** Icons used by the navigation, for `provideIcons`. */
export const NAV_ICONS = {
  lucideBell,
  lucideBoxes,
  lucideBuilding2,
  lucideChartBar,
  lucideChartColumn,
  lucideChevronDown,
  lucideClipboardCheck,
  lucideClipboardList,
  lucideCreditCard,
  lucideDatabaseBackup,
  lucideDownload,
  lucideFileUp,
  lucideFolderTree,
  lucideHistory,
  lucideKeyRound,
  lucideLayoutDashboard,
  lucideLayoutGrid,
  lucideListPlus,
  lucideLock,
  lucideNetwork,
  lucidePackage,
  lucidePackageCheck,
  lucidePackagePlus,
  lucidePercent,
  lucidePrinter,
  lucideReceipt,
  lucideScale,
  lucideSettings,
  lucideShieldCheck,
  lucideShoppingCart,
  lucideSlidersHorizontal,
  lucideTag,
  lucideTags,
  lucideTriangleAlert,
  lucideTruck,
  lucideUsers,
  lucideWallet,
};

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
    icon: 'lucideLayoutDashboard',
    route: '/dashboard',
    permission: 'reports.dashboard.read',
  },
  { key: 'nav.pos', icon: 'lucideShoppingCart', route: '/pos', permission: 'sales.create' },
  { key: 'nav.cash', icon: 'lucideWallet', route: '/cash', permission: 'cash.session.read_own' },
  { key: 'nav.sales', icon: 'lucideReceipt', route: '/sales', permission: 'sales.create' },
  {
    key: 'nav.catalog',
    icon: 'lucideTags',
    route: '/catalog',
    permission: null,
    children: [
      {
        key: 'nav.catalogProducts',
        icon: 'lucideTag',
        route: '/catalog/products',
        permission: 'catalog.read',
      },
      {
        key: 'nav.catalogCategories',
        icon: 'lucideFolderTree',
        route: '/catalog/categories',
        permission: 'catalog.read',
      },
      {
        key: 'nav.catalogModifiers',
        icon: 'lucideListPlus',
        route: '/catalog/modifiers',
        permission: 'catalog.read',
      },
      {
        key: 'nav.catalogTaxes',
        icon: 'lucidePercent',
        route: '/catalog/taxes',
        permission: 'settings.taxes.manage',
      },
      {
        key: 'nav.catalogImport',
        icon: 'lucideFileUp',
        route: '/catalog/import',
        permission: 'catalog.import',
      },
    ],
  },
  {
    key: 'nav.inventory',
    icon: 'lucideBoxes',
    route: '/inventory',
    permission: null,
    children: [
      {
        key: 'nav.inventoryStock',
        icon: 'lucidePackage',
        route: '/inventory/stock',
        permission: 'inventory.read',
      },
      {
        key: 'nav.inventoryAdjustments',
        icon: 'lucideSlidersHorizontal',
        route: '/inventory/adjustments',
        permission: 'inventory.read',
      },
      {
        key: 'nav.inventoryCounts',
        icon: 'lucideClipboardCheck',
        route: '/inventory/counts',
        permission: 'inventory.read',
      },
      {
        key: 'nav.inventoryInitial',
        icon: 'lucidePackagePlus',
        route: '/inventory/initial-stock',
        permission: 'inventory.adjust',
      },
      {
        key: 'nav.inventoryAlerts',
        icon: 'lucideBell',
        route: '/inventory/alerts',
        permission: 'inventory.read',
      },
      {
        key: 'nav.inventoryDiscrepancies',
        icon: 'lucideTriangleAlert',
        route: '/inventory/discrepancies',
        permission: 'inventory.read',
      },
      {
        key: 'nav.inventorySettings',
        icon: 'lucideSettings',
        route: '/inventory/settings',
        permission: 'inventory.settings.update',
      },
    ],
  },
  { key: 'nav.customers', icon: 'lucideUsers', route: '/customers', permission: 'customers.read' },
  {
    key: 'nav.purchasing',
    icon: 'lucideTruck',
    route: '/purchasing',
    permission: null,
    children: [
      {
        key: 'nav.purchasingSuppliers',
        icon: 'lucideTruck',
        route: '/purchasing/suppliers',
        permission: 'purchasing.suppliers.read',
      },
      {
        key: 'nav.purchasingOrders',
        icon: 'lucideClipboardList',
        route: '/purchasing/orders',
        permission: 'purchasing.suppliers.read',
      },
      {
        key: 'nav.purchasingReceipts',
        icon: 'lucidePackageCheck',
        route: '/purchasing/receipts',
        permission: 'purchasing.suppliers.read',
      },
    ],
  },
  {
    key: 'nav.reports',
    icon: 'lucideChartColumn',
    route: '/reports',
    permission: null,
    children: [
      {
        key: 'nav.reportsSales',
        icon: 'lucideChartBar',
        route: '/reports/sales',
        permission: 'reports.sales.read',
      },
      {
        key: 'nav.reportsPayments',
        icon: 'lucideCreditCard',
        route: '/reports/payments',
        permission: 'reports.sales.read',
      },
      {
        key: 'nav.reportsCashDifferences',
        icon: 'lucideScale',
        route: '/reports/cash-differences',
        permission: 'reports.cash.read',
      },
    ],
  },
  {
    key: 'nav.admin',
    icon: 'lucideSettings',
    route: '/admin',
    permission: null,
    children: [
      {
        key: 'nav.adminHome',
        icon: 'lucideLayoutGrid',
        route: '/admin',
        permission: null,
        anyPermission: ADMIN_PERMISSIONS,
      },
      {
        key: 'nav.adminBusiness',
        icon: 'lucideBuilding2',
        route: '/admin/business',
        permission: 'settings.business.read',
      },
      {
        key: 'nav.adminUsers',
        icon: 'lucideUsers',
        route: '/admin/users',
        permission: 'users.read',
      },
      {
        key: 'nav.adminRoles',
        icon: 'lucideShieldCheck',
        route: '/admin/roles',
        permission: 'roles.read',
      },
      {
        key: 'nav.adminBranches',
        icon: 'lucideNetwork',
        route: '/admin/branches',
        permission: 'settings.branches.manage',
      },
      {
        key: 'nav.adminPayments',
        icon: 'lucideCreditCard',
        route: '/admin/payment-methods',
        permission: 'settings.payments.manage',
      },
      {
        key: 'nav.adminSecurity',
        icon: 'lucideLock',
        route: '/admin/security',
        permission: 'settings.security.manage',
      },
      {
        key: 'nav.adminPrinting',
        icon: 'lucidePrinter',
        route: '/admin/printing',
        permission: 'settings.printing.manage',
      },
      {
        key: 'nav.adminApiKeys',
        icon: 'lucideKeyRound',
        route: '/admin/api-keys',
        permission: 'integrations.api_keys.manage',
      },
      {
        key: 'nav.adminAudit',
        icon: 'lucideHistory',
        route: '/admin/audit',
        permission: 'audit.read',
      },
      {
        key: 'nav.adminBackups',
        icon: 'lucideDatabaseBackup',
        route: '/admin/backups',
        permission: 'system.backups.manage',
      },
      {
        key: 'nav.adminExportAll',
        icon: 'lucideDownload',
        route: '/admin/export-all',
        permission: 'system.data.export_all',
      },
    ],
  },
];
