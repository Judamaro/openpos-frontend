// SPDX-License-Identifier: AGPL-3.0-or-later
import { CursorPage } from '@core/api/pagination';
/** Decimals travel as strings: quantities with 3 decimals, money with 4. */

export interface StockLevel {
  branch_id: string;
  variant_id: string;
  sku: string;
  display_name: string;
  on_hand: string;
  reserved: string;
  available: string;
  avg_cost: string;
  /** Effective threshold (branch override ?? variant threshold); `null` = none. */
  threshold: string | null;
  /** Branch override; `null` when the variant default applies. */
  threshold_override: string | null;
  is_low: boolean;
  updated_at: string;
  /** Version of the stock level (If-Match of the threshold PATCH). */
  version: number;
}

export type MovementType =
  | 'INITIAL'
  | 'SALE'
  | 'SALE_VOID'
  | 'RETURN'
  | 'ADJUSTMENT_IN'
  | 'ADJUSTMENT_OUT'
  | 'COUNT_ADJUST'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'PURCHASE_RECEIPT'
  | 'MODIFIER_CONSUMPTION';

export interface StockMovement {
  id: string;
  branch_id: string;
  variant_id: string;
  type: MovementType;
  /** Signed. */
  quantity: string;
  unit_cost: string;
  balance_after: string;
  source_type: string | null;
  source_id: string | null;
  reason_code: string | null;
  note: string | null;
  created_by: string | null;
  created_at: string;
  offline_origin: boolean;
}

export type AdjustmentStatus = 'DRAFT' | 'POSTED' | 'REVERSED';
export type ReasonDirection = 'IN' | 'OUT' | 'BOTH';

export interface AdjustmentReason {
  code: string;
  name: string;
  direction: ReasonDirection;
  requires_note: boolean;
  is_active: boolean;
}

export interface AdjustmentLine {
  id: string;
  line_no: number;
  variant_id: string;
  sku: string;
  display_name: string;
  quantity_delta: string;
  unit_cost: string | null;
}

export interface StockAdjustment {
  id: string;
  branch_id: string;
  number: number;
  /** `AJ-000001` */
  code: string;
  status: AdjustmentStatus;
  reason_code: string;
  note: string | null;
  reverses_id: string | null;
  posted_by: string | null;
  posted_at: string | null;
  total_value: string | null;
  created_at: string;
  created_by: string | null;
  version: number;
  lines: AdjustmentLine[];
}

export interface CreateAdjustmentLine {
  variant_id: string;
  quantity_delta: string;
  unit_cost: string | null;
}

export interface CreateAdjustmentRequest {
  id: string;
  branch_id: string | null;
  reason_code: string;
  note: string | null;
  lines: CreateAdjustmentLine[];
  post: boolean;
}

export interface InitialStockResult {
  import_id: string;
  rows: number;
  applied: number;
}

export type AlertStatus = 'ACTIVE' | 'CLEARED' | 'DISMISSED';

export interface StockAlert {
  id: string;
  branch_id: string;
  variant_id: string;
  sku: string;
  display_name: string;
  threshold: string;
  on_hand_at_trigger: string;
  status: AlertStatus;
  triggered_at: string;
  cleared_at: string | null;
}

export interface ReorderSuggestion {
  variant_id: string;
  sku: string;
  display_name: string;
  on_hand: string;
  threshold: string;
  avg_daily_sales: string;
  days_of_cover: string | null;
  suggested_quantity: string;
}

export type DiscrepancyStatus = 'OPEN' | 'RESOLVED';

export interface StockDiscrepancy {
  id: string;
  branch_id: string;
  variant_id: string;
  sku: string;
  display_name: string;
  sale_id: string | null;
  quantity_short: string;
  status: DiscrepancyStatus;
  created_at: string;
  resolved_by: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
}

export interface InventorySettings {
  adjustment_approval_threshold: string;
  version: number;
}

/** One entry of the `variants` extension of an INSUFFICIENT_STOCK problem. */
export interface InsufficientStockItem {
  variant_id: string;
  sku: string;
  requested: string;
  available: string;
}

// --- physical counts (INV-04) ----------------------------------------------------------------------------------

export type CountScope = 'FULL' | 'PARTIAL';
export type CountStatus = 'OPEN' | 'SUBMITTED' | 'POSTED' | 'CANCELLED';
export type CountMode = 'SET' | 'ADD';
export type UncountedPolicy = 'IGNORE' | 'ZERO';

/**
 * One line of a count. While the count is OPEN, `expected_quantity` and `difference` are null for callers without
 * `inventory.count.approve` (blind count).
 */
export interface StockCountLine {
  id: string;
  line_no: number;
  variant_id: string;
  sku: string;
  display_name: string;
  expected_quantity: string | null;
  counted_quantity: string | null;
  counted_at: string | null;
  counted_by: string | null;
  difference: string | null;
  unit_cost_at_post: string | null;
  movement_id: string | null;
}

/** A physical count; the detail carries one page of its lines, lists leave `lines` null. */
export interface StockCount {
  id: string;
  branch_id: string;
  number: number;
  code: string;
  scope: CountScope;
  status: CountStatus;
  note: string | null;
  uncounted_policy: UncountedPolicy | null;
  created_by: string | null;
  created_at: string;
  submitted_by: string | null;
  submitted_at: string | null;
  posted_by: string | null;
  posted_at: string | null;
  approved_by: string | null;
  cancelled_at: string | null;
  lines_total: number;
  lines_counted: number;
  /** Null while the count is blind for the caller. */
  lines_with_difference: number | null;
  version: number;
  lines: CursorPage<StockCountLine> | null;
}

export interface CreateStockCountRequest {
  branch_id: string | null;
  scope: CountScope;
  variant_ids?: string[];
  note: string | null;
}

/** One item of `PUT /stock-counts/{id}/lines`: exactly one of `variant_id` or `code`. */
export interface CountItem {
  variant_id?: string;
  code?: string;
  quantity: string;
}
