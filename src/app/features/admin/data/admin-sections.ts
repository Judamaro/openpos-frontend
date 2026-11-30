// SPDX-License-Identifier: AGPL-3.0-or-later
export interface AdminSection {
  /** Translation key suffix under `admin.sections.*`. */
  id: string;
  icon: string;
  route: string | null;
  permission: string | null;
  /** Planned for a later phase: shown as a disabled card. */
  comingSoon?: boolean;
}

export const ADMIN_SECTIONS: readonly AdminSection[] = [
  {
    id: 'business',
    icon: 'pi-building',
    route: '/admin/business',
    permission: 'settings.business.read',
  },
  { id: 'users', icon: 'pi-users', route: '/admin/users', permission: 'users.read' },
  { id: 'roles', icon: 'pi-shield', route: '/admin/roles', permission: 'roles.read' },
  {
    id: 'branches',
    icon: 'pi-sitemap',
    route: '/admin/branches',
    permission: 'settings.branches.manage',
  },
  {
    id: 'paymentMethods',
    icon: 'pi-credit-card',
    route: '/admin/payment-methods',
    permission: 'settings.payments.manage',
  },
  {
    id: 'security',
    icon: 'pi-lock',
    route: '/admin/security',
    permission: 'settings.security.manage',
  },
  {
    id: 'printing',
    icon: 'pi-print',
    route: null,
    permission: 'settings.printing.manage',
    comingSoon: true,
  },
  {
    id: 'apiKeys',
    icon: 'pi-key',
    route: null,
    permission: 'integrations.api_keys.manage',
    comingSoon: true,
  },
  { id: 'audit', icon: 'pi-history', route: null, permission: 'audit.read', comingSoon: true },
  {
    id: 'backups',
    icon: 'pi-database',
    route: null,
    permission: 'system.backups.manage',
    comingSoon: true,
  },
];
