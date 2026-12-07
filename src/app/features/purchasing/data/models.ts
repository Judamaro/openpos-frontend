// SPDX-License-Identifier: AGPL-3.0-or-later

export type SupplierStatus = 'ACTIVE' | 'INACTIVE';

/** `GET /suppliers/{id}` (COM-01). `phone` is E.164. */
export interface Supplier {
  id: string;
  name: string;
  tax_id: string | null;
  code: string | null;
  email: string | null;
  phone: string | null;
  payment_terms_days: number;
  notes: string | null;
  status: SupplierStatus;
  created_at: string;
  updated_at: string;
  version: number;
}

/** `POST /suppliers`: an omitted optional field stays empty. */
export interface CreateSupplierRequest {
  name: string;
  tax_id?: string;
  code?: string;
  email?: string;
  phone?: string;
  payment_terms_days?: number;
  notes?: string;
}

/** `PATCH /suppliers/{id}`: a field not sent stays; an empty optional text (`""`) clears it. */
export interface UpdateSupplierRequest {
  name?: string;
  tax_id?: string;
  code?: string;
  email?: string;
  phone?: string;
  payment_terms_days?: number;
  notes?: string;
  status?: SupplierStatus;
}

/** A variant a supplier sells (`GET /suppliers/{id}/products`). `last_cost` is a decimal string. */
export interface SupplierProduct {
  id: string;
  supplier_id: string;
  variant_id: string;
  sku: string;
  display_name: string;
  supplier_sku: string | null;
  last_cost: string | null;
  last_cost_at: string | null;
  is_preferred: boolean;
  version: number;
}

/** One item of `PUT /suppliers/{id}/products`: a null or omitted field keeps its value; `""` clears the SKU. */
export interface SupplierProductInput {
  variant_id: string;
  supplier_sku?: string | null;
  is_preferred?: boolean | null;
}

export interface SupplierListQuery {
  q?: string;
  status?: SupplierStatus | null;
  cursor?: string | null;
  limit?: number;
}

// --- COM-02 purchase orders ------------------------------------------------------------------------------------

export type PurchaseOrderStatus =
  'DRAFT' | 'APPROVED' | 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'CANCELLED' | 'CLOSED';

export const PURCHASE_ORDER_STATUSES: readonly PurchaseOrderStatus[] = [
  'DRAFT',
  'APPROVED',
  'PARTIALLY_RECEIVED',
  'RECEIVED',
  'CANCELLED',
  'CLOSED',
];

/** A line of `GET /purchase-orders/{id}`. Quantities (3 decimals) and costs (4) are decimal strings. */
export interface PurchaseOrderLine {
  id: string;
  line_no: number;
  variant_id: string;
  sku: string;
  display_name: string;
  quantity_ordered: string;
  unit_cost: string;
  quantity_received: string;
  quantity_pending: string;
}

/** `GET /purchase-orders/{id}`. `expected_at` is a calendar day (`YYYY-MM-DD`). */
export interface PurchaseOrder {
  id: string;
  number: number;
  code: string;
  supplier_id: string;
  branch_id: string;
  status: PurchaseOrderStatus;
  expected_at: string | null;
  note: string | null;
  currency: string;
  subtotal: string;
  approved_by: string | null;
  approved_at: string | null;
  closed_by: string | null;
  closed_at: string | null;
  cancelled_at: string | null;
  created_by: string | null;
  created_at: string;
  version: number;
  lines: PurchaseOrderLine[];
}

/** One line of `POST /purchase-orders` and `PUT /purchase-orders/{id}/lines`. An omitted cost is proposed. */
export interface PurchaseLineInput {
  variant_id: string;
  quantity_ordered: string;
  unit_cost?: string;
}

export interface CreatePurchaseOrderRequest {
  supplier_id: string;
  branch_id?: string;
  expected_at?: string;
  note?: string;
  lines: PurchaseLineInput[];
}

/** `PATCH /purchase-orders/{id}`: a field not sent stays; an empty note clears it. */
export interface UpdatePurchaseOrderRequest {
  supplier_id?: string;
  branch_id?: string;
  expected_at?: string;
  note?: string;
}

export interface PurchaseOrderListQuery {
  supplier_id?: string | null;
  branch_id?: string | null;
  status?: PurchaseOrderStatus | null;
  cursor?: string | null;
  limit?: number;
}

// --- COM-03 goods receipts -------------------------------------------------------------------------------------

export type GoodsReceiptStatus = 'DRAFT' | 'POSTED' | 'CANCELLED';

export const GOODS_RECEIPT_STATUSES: readonly GoodsReceiptStatus[] = [
  'DRAFT',
  'POSTED',
  'CANCELLED',
];

export interface GoodsReceiptLine {
  id: string;
  line_no: number;
  /** The order line it receives; null on a direct receipt. */
  po_line_id: string | null;
  variant_id: string;
  sku: string;
  display_name: string;
  quantity: string;
  unit_cost: string;
}

/** `GET /goods-receipts/{id}`. */
export interface GoodsReceipt {
  id: string;
  number: number;
  code: string;
  supplier_id: string;
  branch_id: string;
  purchase_order_id: string | null;
  status: GoodsReceiptStatus;
  supplier_invoice_number: string | null;
  received_at: string;
  note: string | null;
  total: string;
  posted_by: string | null;
  posted_at: string | null;
  /** Who authorized receiving more than was pending. */
  authorized_by: string | null;
  cancelled_at: string | null;
  created_by: string | null;
  created_at: string;
  version: number;
  lines: GoodsReceiptLine[];
}

/** A receipt line: `po_line_id` against an order, `variant_id` on a direct receipt. Quantity zero or more. */
export interface ReceiptLineInput {
  po_line_id?: string;
  variant_id?: string;
  quantity: string;
  unit_cost?: string;
}

/**
 * `POST /goods-receipts`: against an order (`purchase_order_id`; omitted lines receive everything pending at the
 * order cost) or direct (`supplier_id` and lines; needs `purchasing.receipts.direct`).
 */
export interface CreateGoodsReceiptRequest {
  purchase_order_id?: string;
  supplier_id?: string;
  branch_id?: string;
  supplier_invoice_number?: string;
  note?: string;
  lines?: ReceiptLineInput[];
}

export interface GoodsReceiptListQuery {
  supplier_id?: string | null;
  purchase_order_id?: string | null;
  status?: GoodsReceiptStatus | null;
  cursor?: string | null;
  limit?: number;
}

/** One line of the `lines` extension of OVER_RECEIPT_NOT_ALLOWED. */
export interface OverReceiptLine {
  po_line_id: string;
  variant_id: string;
  pending: string;
  received: string;
}
