// SPDX-License-Identifier: AGPL-3.0-or-later

/** Permissions a supervisor is asked for that have their own words in `override.actions` (dots become `_`). */
export const OVERRIDE_ACTIONS: ReadonlySet<string> = new Set([
  'catalog.prices.update',
  'inventory.adjust',
  'inventory.adjust.approve',
  'inventory.count.approve',
  'sales.price.override',
  'sales.discount.apply_above_limit',
  'sales.line.remove_after_print',
  'sales.void',
  'sales.void.closed_session',
  'sales.layaway.cancel',
  'cash.movement.approve',
  'cash.difference.approve',
  'customers.delete',
  'customers.credit.manage',
  'purchasing.receipts.over_receive',
]);

/** Translation key of the action that needs `permission`; a generic one when it has no words of its own. */
export const overrideActionKey = (permission: string | undefined): string =>
  `override.actions.${permission && OVERRIDE_ACTIONS.has(permission) ? permission.replaceAll('.', '_') : 'other'}`;
