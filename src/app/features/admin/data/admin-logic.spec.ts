// SPDX-License-Identifier: AGPL-3.0-or-later
import { buildBusinessPatch, isEmptyPatch, toFormValue } from './business-diff';
import { BusinessSettings, PermissionInfo } from './models';
import { formatCountdown, remainingSeconds } from './pairing';
import {
  groupPermissions,
  groupState,
  selectedCodes,
  toggleGroup,
  togglePermission,
} from './permission-matrix';

const perm = (code: string, sensitive = false): PermissionInfo => ({
  code,
  module: code.split('.')[0],
  description: code,
  is_sensitive: sensitive,
});
const CATALOG = [
  perm('users.read'),
  perm('users.update'),
  perm('sales.create'),
  perm('sales.void', true),
  perm('sales.discount.apply'),
];

describe('permission matrix', () => {
  it('groups by module keeping catalog order', () => {
    const g = groupPermissions(CATALOG);
    expect(g.map((x) => x.module)).toEqual(['users', 'sales']);
    expect(g[1].permissions.map((p) => p.code)).toEqual([
      'sales.create',
      'sales.void',
      'sales.discount.apply',
    ]);
  });

  it('toggles single permissions immutably', () => {
    const base = new Set(['users.read']);
    const next = togglePermission(base, 'users.update');
    expect([...next].sort()).toEqual(['users.read', 'users.update']);
    expect(base.size).toBe(1);
    expect(togglePermission(next, 'users.read').has('users.read')).toBe(false);
  });

  it('select-all per module: none/some -> all, all -> none', () => {
    const [users, sales] = groupPermissions(CATALOG);
    let sel: ReadonlySet<string> = new Set(['sales.void']);
    expect(groupState(sel, sales)).toBe('some');
    sel = toggleGroup(sel, sales);
    expect(groupState(sel, sales)).toBe('all');
    expect(groupState(sel, users)).toBe('none');
    sel = toggleGroup(sel, sales);
    expect(groupState(sel, sales)).toBe('none');
  });

  it('selectedCodes follows catalog order', () => {
    expect(selectedCodes(new Set(['sales.void', 'users.read']), CATALOG)).toEqual([
      'users.read',
      'sales.void',
    ]);
  });
});

const settings = (over: Partial<BusinessSettings> = {}): BusinessSettings => ({
  legal_name: 'Tienda SAS',
  trade_name: null,
  tax_id: '890900608-9',
  address: 'Calle 1',
  city: null,
  country_code: 'CO',
  base_currency: 'COP',
  timezone: 'America/Bogota',
  locale: 'es-CO',
  prices_include_tax: true,
  rounding_mode: 'HALF_UP',
  cash_rounding_increment: null,
  require_discount_reason: false,
  logo_asset_id: null,
  logo_mono_asset_id: null,
  setup_completed: true,
  currency_locked: false,
  version: 3,
  ...over,
});

describe('buildBusinessPatch', () => {
  it('is empty when nothing changed', () => {
    const s = settings();
    expect(isEmptyPatch(buildBusinessPatch(s, toFormValue(s)))).toBe(true);
  });

  it('sends only changed fields', () => {
    const s = settings();
    const v = { ...toFormValue(s), city: ' Cali ', prices_include_tax: false };
    expect(buildBusinessPatch(s, v)).toEqual({ city: 'Cali', prices_include_tax: false });
  });

  it('clears optional texts with "" and the cash increment with "0"', () => {
    const s = settings({ address: 'Calle 1', cash_rounding_increment: '50.0000' });
    const v = { ...toFormValue(s), address: '', cash_rounding_increment: null };
    expect(buildBusinessPatch(s, v)).toEqual({ address: '', cash_rounding_increment: '0.0000' });
  });

  it('formats a new cash increment as a money string', () => {
    const s = settings();
    const v = { ...toFormValue(s), cash_rounding_increment: '100' };
    expect(buildBusinessPatch(s, v)).toEqual({ cash_rounding_increment: '100.0000' });
  });

  it('never sends the base currency when it is locked', () => {
    const s = settings({ currency_locked: true });
    const v = { ...toFormValue(s), base_currency: 'USD' };
    expect(buildBusinessPatch(s, v)).toEqual({});
    const free = settings();
    expect(buildBusinessPatch(free, { ...toFormValue(free), base_currency: 'USD' })).toEqual({
      base_currency: 'USD',
    });
  });
});

describe('pairing countdown', () => {
  const now = Date.parse('2026-01-01T10:00:00Z');
  it('computes remaining seconds and never goes negative', () => {
    expect(remainingSeconds('2026-01-01T10:10:00Z', now)).toBe(600);
    expect(remainingSeconds('2026-01-01T09:59:00Z', now)).toBe(0);
    expect(remainingSeconds('garbage', now)).toBe(0);
  });
  it('formats mm:ss', () => {
    expect(formatCountdown(600)).toBe('10:00');
    expect(formatCountdown(65)).toBe('01:05');
    expect(formatCountdown(-3)).toBe('00:00');
  });
});
