// SPDX-License-Identifier: AGPL-3.0-or-later
export interface Currency {
  code: string;
  name: string;
  minor_units: number;
  symbol: string;
}

export type RoundingMode = 'HALF_UP' | 'HALF_EVEN';

/** Body of `POST /setup` (snake_case; `cash_rounding_increment` is a JSON number). */
export interface SetupRequest {
  business: {
    legal_name: string;
    trade_name?: string;
    tax_id: string;
    address?: string;
    city?: string;
    country_code: string;
    base_currency: string;
    timezone: string;
    locale?: string;
    prices_include_tax: boolean;
    rounding_mode: RoundingMode;
    cash_rounding_increment?: number;
  };
  admin: {
    username: string;
    full_name: string;
    email?: string;
    password: string;
    pin?: string;
  };
  branch?: { name?: string; address?: string; phone?: string };
  register?: { name?: string; ticket_prefix?: string };
}

export interface SetupResult {
  setup_completed: boolean;
  branch_id: string;
  register_id: string;
  admin_user_id: string;
  terminal: { terminal_id: string; device_token: string };
}
