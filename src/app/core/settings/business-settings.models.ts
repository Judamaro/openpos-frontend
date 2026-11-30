// SPDX-License-Identifier: AGPL-3.0-or-later
export type RoundingMode = 'HALF_UP' | 'HALF_EVEN';

/** Response of `GET /settings/business` (snake_case; money as decimal string). */
export interface BusinessSettings {
  legal_name: string;
  trade_name: string | null;
  tax_id: string;
  address: string | null;
  city: string | null;
  country_code: string;
  base_currency: string;
  timezone: string;
  locale: string;
  prices_include_tax: boolean;
  rounding_mode: RoundingMode;
  cash_rounding_increment: string | null;
  require_discount_reason: boolean;
  logo_asset_id: string | null;
  logo_mono_asset_id: string | null;
  setup_completed: boolean;
  currency_locked: boolean;
  version: number;
}

/** Item of `GET /currencies` (any authenticated user). */
export interface CurrencyInfo {
  code: string;
  name: string;
  minor_units: number;
  symbol: string;
}
