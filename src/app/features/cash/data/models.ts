// SPDX-License-Identifier: AGPL-3.0-or-later
import { SessionMethodTotal } from '@shared/cash/cash-session.models';

export type {
  CashSession,
  CashSessionStatus,
  SessionMethodTotal,
} from '@shared/cash/cash-session.models';

export type MovementType = 'IN' | 'OUT';

export interface CashMovement {
  id: string;
  session_id: string;
  number: number;
  type: MovementType;
  amount: string;
  reason_code: string;
  note: string | null;
  reference_type: string | null;
  reference_id: string | null;
  reverses_id: string | null;
  reversed_by_id: string | null;
  reversed: boolean;
  authorized_by: string | null;
  is_automatic: boolean;
  created_at: string;
  created_by: string | null;
}

/** One line of a count: `value` as a money string, `count` an integer. */
export interface BreakdownLine {
  value: string;
  count: number;
}

export interface MethodCount {
  method_id: string;
  amount: string;
}

export interface OpenSessionRequest {
  id: string;
  register_id: string;
  opening_float: string | null;
  opening_breakdown: BreakdownLine[] | null;
  note: string | null;
}

export interface DeclareRequest {
  counted_cash: string | null;
  breakdown: BreakdownLine[] | null;
  method_counts: MethodCount[];
  float_left: string | null;
}

export interface DeclareResult {
  session_id: string;
  status: string;
  expected_cash: string;
  counted_cash: string;
  cash_difference: string;
  tolerance: string;
  out_of_tolerance: boolean;
  float_left: string;
  vault_drop: string;
  methods: SessionMethodTotal[];
  version: number;
}

export interface RecordMovementRequest {
  id: string;
  type: MovementType;
  amount: string;
  reason_code: string;
  note: string | null;
}

export interface Denomination {
  currency_code: string;
  value: string;
  kind: 'BILL' | 'COIN';
}

export interface PaymentMethod {
  id: string;
  code: string;
  name: string;
  kind: string;
}

export interface RegisterOption {
  id: string;
  branch_id: string;
  code: string;
  name: string;
  status: string;
}

export interface ZReport {
  generated_at: string;
  currency: string;
  currency_minor_units: number;
  timezone: string;
  business: {
    legal_name: string;
    trade_name: string | null;
    tax_id: string;
    address: string | null;
    city: string | null;
  };
  session: {
    id: string;
    number: number;
    register_id: string;
    register_name: string | null;
    branch_id: string;
    branch_name: string | null;
    opened_at: string;
    closed_at: string | null;
    opened_by_name: string | null;
    closed_by_name: string | null;
    approved_by_name: string | null;
    opening_note: string | null;
    closing_note: string | null;
  };
  cash: {
    opening_float: string;
    cash_sales: string;
    cash_refunds: string;
    movements_in: string;
    movements_out: string;
    expected_cash: string;
    counted_cash: string;
    cash_difference: string;
    tolerance: string;
    out_of_tolerance: boolean;
    vault_drop: string;
    float_left: string;
  };
  methods: SessionMethodTotal[];
  sales: {
    sales_count: number;
    gross_total: string;
    discounts_total: string;
    taxes: { name: string; rate: string; taxable_base: string; tax_amount: string }[];
    voids_count: number;
    voids_amount: string;
    first_ticket_number: string | null;
    last_ticket_number: string | null;
    sold_by_cashier: {
      cashier_id: string;
      name: string | null;
      sales_count: number;
      amount: string;
    }[];
  };
  movements: CashMovement[];
}
