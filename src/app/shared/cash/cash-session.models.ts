// SPDX-License-Identifier: AGPL-3.0-or-later

export type CashSessionStatus = 'OPEN' | 'CLOSING' | 'CLOSED';

/** `summary` of a session: the ledger arithmetic (null while the blind close hides it). Money = decimal strings. */
export interface CashSummary {
  opening_float: string;
  cash_sales: string;
  cash_refunds: string;
  movements_in: string;
  movements_out: string;
  vault_drops: string;
  expected_cash: string;
}

export interface SessionMethodTotal {
  method_id: string;
  code: string;
  name: string;
  kind: string;
  expected_amount: string | null;
  counted_amount: string | null;
  difference: string | null;
}

/** `GET /cash-sessions/{id}` and `GET /registers/{id}/current-session`. */
export interface CashSession {
  id: string;
  register_id: string;
  branch_id: string;
  number: number;
  status: CashSessionStatus;
  opened_by: string;
  opened_by_name: string | null;
  opened_at: string;
  /**
   * Who sells in the session now: the opener until it is released, `null` while released (waiting for a cashier to
   * take it), then whoever took it. Missing from backends older than the release of sessions.
   */
  holder_id?: string | null;
  holder_name?: string | null;
  opening_float: string;
  opening_breakdown: Record<string, number> | null;
  suggested_float: string | null;
  opening_note: string | null;
  allow_shared: boolean;
  blind_close: boolean;
  closing_tolerance: string;
  currency: string;
  closing_started_at: string | null;
  declared: boolean;
  counted_cash: string | null;
  closing_breakdown: Record<string, number> | null;
  float_left: string | null;
  closed_by: string | null;
  closed_by_name: string | null;
  closed_at: string | null;
  expected_cash: string | null;
  cash_difference: string | null;
  closing_note: string | null;
  approved_by: string | null;
  expected_hidden: boolean;
  summary: CashSummary | null;
  method_totals: SessionMethodTotal[];
  version: number;
}
