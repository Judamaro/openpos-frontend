// SPDX-License-Identifier: AGPL-3.0-or-later
import { fromBig, parseDecimal } from '@shared/util/decimal';
import { BusinessSettings, BusinessSettingsPatch, RoundingMode } from './models';

/** Value of the business settings form. */
export interface BusinessFormValue {
  legal_name: string;
  trade_name: string;
  tax_id: string;
  address: string;
  city: string;
  country_code: string;
  base_currency: string;
  timezone: string;
  locale: string;
  prices_include_tax: boolean;
  rounding_mode: RoundingMode;
  cash_rounding_increment: string | null;
  require_discount_reason: boolean;
}

/** Form value for an existing settings document. */
export function toFormValue(s: BusinessSettings): BusinessFormValue {
  return {
    legal_name: s.legal_name,
    trade_name: s.trade_name ?? '',
    tax_id: s.tax_id,
    address: s.address ?? '',
    city: s.city ?? '',
    country_code: s.country_code,
    base_currency: s.base_currency,
    timezone: s.timezone,
    locale: s.locale,
    prices_include_tax: s.prices_include_tax,
    rounding_mode: s.rounding_mode,
    cash_rounding_increment: s.cash_rounding_increment,
    require_discount_reason: s.require_discount_reason,
  };
}

const TEXT_FIELDS = [
  'legal_name',
  'trade_name',
  'tax_id',
  'address',
  'city',
  'country_code',
  'timezone',
  'locale',
] as const;

/**
 * Minimal `PATCH /settings/business` body: only the fields that differ from the loaded document.
 * Optional texts cleared by the user are sent as "" (backend clears them); an emptied cash rounding increment is
 * sent as "0" (backend clears it). The base currency is never sent while `currency_locked`.
 */
export function buildBusinessPatch(
  original: BusinessSettings,
  value: BusinessFormValue,
): BusinessSettingsPatch {
  const before = toFormValue(original);
  const patch: BusinessSettingsPatch = {};

  for (const f of TEXT_FIELDS) {
    const next = value[f].trim();
    if (next !== before[f].trim()) patch[f] = next;
  }
  if (!original.currency_locked && value.base_currency !== before.base_currency) {
    patch.base_currency = value.base_currency;
  }
  if (value.prices_include_tax !== before.prices_include_tax) {
    patch.prices_include_tax = value.prices_include_tax;
  }
  if (value.rounding_mode !== before.rounding_mode) patch.rounding_mode = value.rounding_mode;
  if (value.require_discount_reason !== before.require_discount_reason) {
    patch.require_discount_reason = value.require_discount_reason;
  }

  const was = parseDecimal(before.cash_rounding_increment);
  const now = parseDecimal(value.cash_rounding_increment);
  const wasN = was ?? parseDecimal('0');
  const nowN = now ?? parseDecimal('0');
  if (wasN && nowN && !wasN.eq(nowN)) patch.cash_rounding_increment = fromBig(nowN);

  return patch;
}

export const isEmptyPatch = (p: object): boolean => Object.keys(p).length === 0;
