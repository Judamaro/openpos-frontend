// SPDX-License-Identifier: AGPL-3.0-or-later
// Wire models of the Sales module (snake_case). Money = decimal string (4 places), quantity = string (3), rate = string (6).

export type SaleStatus =
  | 'DRAFT'
  | 'PARKED'
  | 'SPLIT'
  | 'PARTIALLY_PAID'
  | 'COMPLETED'
  | 'DISCARDED'
  | 'CANCELLED'
  | 'VOIDED'
  | 'VOID_PENDING_FISCAL';

export type SellBy = 'UNIT' | 'WEIGHT';
export type DiscountKind = 'PERCENT' | 'AMOUNT';
export type PaymentKind = 'CASH' | 'CARD' | 'TRANSFER' | 'VOUCHER' | 'STORE_CREDIT' | 'OTHER';

export interface SaleCustomer {
  id: string;
  display_name: string;
  document_type: string | null;
  document_number: string | null;
  is_system: boolean;
}

export interface SaleLineTax {
  tax_rate_id: string;
  name: string;
  type: string;
  rate: string;
  is_compound: boolean;
  fiscal_code: string | null;
  base: string;
  amount: string;
}

export interface Discount {
  type: DiscountKind;
  value: string;
  amount: string;
  reason_code: string | null;
  authorized_by: string | null;
}

export interface SaleLine {
  id: string;
  line_no: number;
  variant_id: string;
  sku: string;
  name: string;
  sell_by: SellBy;
  uom: string | null;
  quantity: string;
  unit_price: string;
  unit_price_overridden: boolean;
  no_discount: boolean;
  discount: Discount | null;
  document_discount_share: string;
  gross_amount: string;
  net_amount: string;
  tax_amount: string;
  total: string;
  note: string | null;
  taxes: SaleLineTax[];
  /** A modifier sub-line (CAT-05) follows its parent line and is never split or changed on its own. */
  is_modifier?: boolean;
  parent_line_id?: string | null;
  /** The catalog option a modifier sub-line was created from. */
  modifier_option_id?: string | null;
}

export interface TaxBreakdownEntry {
  name: string;
  type: string;
  rate: string;
  fiscal_code: string | null;
  taxable_base: string;
  tax_amount: string;
}

/** Backend `CardBrand` (SNAKE_CASE_UPPER). */
export const CARD_BRANDS = [
  'VISA',
  'MASTERCARD',
  'AMEX',
  'DINERS',
  'DISCOVER',
  'JCB',
  'OTHER',
] as const;
export type CardBrand = (typeof CARD_BRANDS)[number];

export interface SalePayment {
  id: string;
  method_id: string;
  method_code: string;
  method: string;
  kind: PaymentKind;
  amount: string;
  tendered_amount: string | null;
  change_amount: string;
  reference: string | null;
  card_brand?: CardBrand | null;
  last4?: string | null;
  proof_asset_id: string | null;
  status: string;
  opens_drawer: boolean;
}

/** `SaleDto`: every mutation of the cart returns the whole recalculated sale (never compute totals on the client). */
export interface Sale {
  id: string;
  branch_id: string;
  register_id: string;
  terminal_id: string;
  cash_session_id: string;
  cashier_id: string;
  customer: SaleCustomer | null;
  status: SaleStatus;
  ticket_number: string | null;
  currency: string;
  prices_include_tax: boolean;
  subtotal: string;
  discount_total: string;
  tax_total: string;
  total: string;
  rounding_adjustment: string;
  paid_total: string;
  change_total: string;
  document_discount: Discount | null;
  lines: SaleLine[];
  tax_breakdown: TaxBreakdownEntry[];
  note: string | null;
  issued_at: string;
  created_at: string;
  completed_at: string | null;
  payments: SalePayment[];
  receipt_url: string | null;
  print_status: string;
  reprint_count: number;
  voided_at: string | null;
  void_reason: string | null;
  void_note: string | null;
  /** POS-02: when it was parked (kept after it is resumed) and its label. */
  parked_at?: string | null;
  parked_label?: string | null;
  /** POS-05: the sale this one was split from, and the children of a SPLIT sale. */
  split_from_id?: string | null;
  split_into?: string[];
  /** PAG-03: when the layaway expires (kept after it is completed or cancelled); null for a sale that never was one. */
  layaway_expires_at?: string | null;
  /** PAG-03: what a PARTIALLY_PAID sale still has to receive; null otherwise. */
  layaway_balance?: string | null;
  /** PAG-03: when, why and by whom a layaway was cancelled. */
  cancelled_at?: string | null;
  cancel_reason?: string | null;
  cancelled_by?: string | null;
  version: number;
}

export interface DiscountReason {
  code: string;
  name: string;
  is_active: boolean;
}

export interface VoidReason {
  code: string;
  name: string;
  is_active: boolean;
}

// ---- requests ------------------------------------------------------------------------------------------------------

export interface CreateSaleRequest {
  id: string;
  customer_id?: string | null;
}

/** `variant_id` xor `code`. `quantity` ([QuantityString]) and `unit_price` ([MoneyString]) are decimal strings. */
export interface AddLineRequest {
  variant_id?: string;
  code?: string;
  quantity?: string;
  unit_price?: string;
  /** Ids of the modifier options picked (CAT-05); each becomes a sub-line that follows the line's quantity. */
  modifiers?: string[];
}

export interface UpdateLineRequest {
  quantity?: string;
  unit_price?: string;
  note?: string | null;
}

/** `value` is [MoneyString] -> decimal string (also for PERCENT). */
export interface DiscountRequest {
  type: DiscountKind;
  value: string;
  reason_code: string | null;
}

/** `amount` and `tendered_amount` are [MoneyString] -> decimal strings. `id` must be a client UUID v7. */
export interface PaymentRequest {
  id: string;
  method_id: string;
  amount: string;
  tendered_amount?: string;
  reference?: string;
  /** Card methods only (PAG-05). */
  card_brand?: CardBrand;
  /** Card methods only: exactly four digits, never the card number. */
  last4?: string;
}

export interface CompleteSaleRequest {
  payments: PaymentRequest[];
  print?: boolean;
  note?: string | null;
}

/** `POST /sales/{id}/layaway`: the deposit (no STORE_CREDIT) and an optional expiry (today + `layaway_days` by default). */
export interface StartLayawayRequest {
  payments: PaymentRequest[];
  expires_at?: string | null;
}

/** `POST /sales/{id}/cancel-layaway`: `refund_method_id` is a CASH or STORE_CREDIT method; cash when omitted. */
export interface CancelLayawayRequest {
  reason: string;
  refund_method_id?: string | null;
}

/** `GET/PATCH /settings/sales` (PAG-03 RN-7). `layaway_min_deposit_percent` is a [MoneyString]. */
export interface SalesSettings {
  layaway_min_deposit_percent: string;
  layaway_days: number;
  version: number;
}

export interface SalesSettingsRequest {
  layaway_min_deposit_percent?: string;
  layaway_days?: number;
}

export interface VoidSaleRequest {
  reason_code: string;
  note?: string | null;
}

export interface PrintStatusRequest {
  status: 'PRINTED' | 'FAILED';
  error?: string;
  printer_id?: string;
}

// ---- receipt (ReceiptDocument, TIC-01) -----------------------------------------------------------------------------

export interface ReceiptLine {
  sku: string;
  name: string;
  quantity: string;
  uom: string | null;
  unit_price: string;
  discount_amount: string;
  tax_amount: string;
  total: string;
  note: string | null;
  /** A modifier sub-line, printed under its parent (CAT-05). */
  is_modifier?: boolean;
}

export interface ReceiptTax {
  name: string;
  rate: string;
  taxable_base: string;
  tax_amount: string;
  is_fixed: boolean;
}

export interface ReceiptPayment {
  method: string;
  kind: string;
  amount: string;
  tendered_amount: string | null;
  change_amount: string;
  reference: string | null;
  card_brand?: CardBrand | null;
  last4?: string | null;
}

export interface ReceiptDocument {
  sale_id: string;
  /** Null on the receipt of a layaway in progress. */
  ticket_number: string | null;
  status: string;
  is_voided: boolean;
  void_legend: string | null;
  is_copy: boolean;
  reprint_number: number | null;
  reprinted_at: string | null;
  business: {
    legal_name: string;
    trade_name: string | null;
    tax_id: string;
    address: string | null;
    city: string | null;
    logo_mono_asset_id: string | null;
  };
  branch_name: string | null;
  register_name: string | null;
  cashier_name: string | null;
  customer: {
    id: string;
    name: string;
    document_type: string | null;
    document_number: string | null;
  } | null;
  issued_at: string;
  time_zone: string;
  locale: string;
  currency: string;
  currency_symbol: string;
  minor_units: number;
  lines: ReceiptLine[];
  subtotal: string;
  discount_total: string;
  taxes: ReceiptTax[];
  tax_total: string;
  total: string;
  rounding_adjustment: string;
  payments: ReceiptPayment[];
  paid_total: string;
  change_total: string;
  opens_drawer: boolean;
  /** PAG-03: figures of a layaway in progress (its receipt has no ticket number yet). */
  layaway?: { total: string; paid: string; balance: string; expires_at: string } | null;
  qr_content: string;
  template: { id: string; name: string; paper_width: number; body: string } | null;
}

/** `POST /pricing/preview` response (only what the POS reads). */
export interface PricingPreview {
  total: string;
  cash_rounding_adjustment: string;
  payable_in_cash: string;
}

export interface PricingPreviewRequest {
  lines: {
    variant_id: string;
    unit_price: string;
    quantity: string;
    no_discount?: boolean;
    discount?: { type: DiscountKind; value: string };
    /** Modifier options of the line (CAT-05): the server prices each as a sub-line. */
    modifiers?: string[];
  }[];
  document_discount?: { type: DiscountKind; value: string };
}

// ---- search (TIC-03) -----------------------------------------------------------------------------------------------

/** `SaleSummaryDto`: one row of `GET /sales` (`total` is a [MoneyString]). */
export interface SaleSummary {
  id: string;
  ticket_number: string | null;
  status: SaleStatus;
  total: string;
  currency: string;
  customer_id: string;
  cashier_id: string;
  register_id: string;
  cash_session_id: string;
  completed_at: string | null;
  voided_at: string | null;
  reprint_count: number;
  /** POS-02: rows of `status=PARKED`. */
  parked_label?: string | null;
  parked_at?: string | null;
  parked_by?: string | null;
  /** PAG-03: rows of `status=PARTIALLY_PAID` (layaways in progress). */
  paid_total?: string | null;
  balance?: string | null;
  expires_at?: string | null;
  /** Past its expiry: a layaway is never cancelled by itself. */
  expired?: boolean | null;
}

/**
 * Statuses the sales history filters by: the sales with a ticket number, and the layaways (PAG-03) in progress or
 * cancelled, which have none.
 */
export const SEARCHABLE_SALE_STATUSES = [
  'COMPLETED',
  'VOIDED',
  'VOID_PENDING_FISCAL',
  'PARTIALLY_PAID',
  'CANCELLED',
] as const;
export type SearchableSaleStatus = (typeof SEARCHABLE_SALE_STATUSES)[number];

/** Filters of the sales search as the UI holds them (dates are calendar days, interpreted in the business timezone). */
export interface SaleSearchFilters {
  ticketNumber?: string | null;
  /** `YYYY-MM-DD`, inclusive. */
  fromDate?: string | null;
  /** `YYYY-MM-DD`, inclusive. */
  toDate?: string | null;
  /** Exact total (the backend has no min/max): decimal text. */
  total?: string | null;
  customerId?: string | null;
  referenceLast4?: string | null;
  status?: SearchableSaleStatus | null;
}

/** One portion of a line in a part of a split (`quantity` is a [QuantityString]). */
export interface SplitLineRequest {
  line_id: string;
  quantity: string;
}

/** `POST /sales/{id}/split`: 2 to 10 parts that assign every quantity of every (non-modifier) line exactly. */
export interface SplitSaleRequest {
  parts: { lines: SplitLineRequest[] }[];
}
