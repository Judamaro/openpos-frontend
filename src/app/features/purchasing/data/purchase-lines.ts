// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  MONEY_DECIMALS,
  QTY_DECIMALS,
  fromBig,
  parseDecimal,
  sumDecimals,
} from '@shared/util/decimal';
import {
  CreatePurchaseOrderRequest,
  GoodsReceiptLine,
  PurchaseLineInput,
  PurchaseOrder,
  PurchaseOrderLine,
  ReceiptLineInput,
  UpdatePurchaseOrderRequest,
} from './models';

/** Backend limits of orders and receipts (`PurchaseOrder.Max*`, `GoodsReceipt.Max*`). */
export const PURCHASE_LIMITS = { lines: 500, note: 500, invoiceNumber: 40 } as const;

/**
 * One editable line of an order or a receipt. `poLineId` is set on a receipt against an order; `unitCost` "" leaves
 * the cost to the server (the supplier's last cost, else the catalog cost; on an order receipt, the order's cost).
 */
export interface LineDraft {
  variantId: string;
  poLineId: string | null;
  sku: string;
  name: string;
  quantity: string;
  unitCost: string;
}

export type LineIssue = 'quantity_invalid' | 'cost_invalid';

/**
 * A quantity with at most 3 decimals, normalised to 3 places: greater than zero, or zero or more with `allowZero`
 * (a receipt line may receive nothing). `null` when invalid.
 */
export function quantityOf(raw: string, allowZero = false): string | null {
  const q = parseDecimal(raw);
  if (!q || !q.round(QTY_DECIMALS).eq(q)) return null;
  if (allowZero ? q.lt(0) : q.lte(0)) return null;
  return fromBig(q, QTY_DECIMALS);
}

/** A cost of zero or more with at most 4 decimals, normalised; `undefined` when empty (proposed), `null` when invalid. */
export function costOf(raw: string): string | null | undefined {
  if (!raw.trim()) return undefined;
  const c = parseDecimal(raw);
  if (!c || c.lt(0) || !c.round(MONEY_DECIMALS).eq(c)) return null;
  return fromBig(c, MONEY_DECIMALS);
}

/** Issues per line index (only lines that have some). */
export function lineIssues(
  lines: readonly LineDraft[],
  allowZero = false,
): Record<number, LineIssue[]> {
  const out: Record<number, LineIssue[]> = {};
  lines.forEach((l, i) => {
    const issues: LineIssue[] = [];
    if (quantityOf(l.quantity, allowZero) === null) issues.push('quantity_invalid');
    if (costOf(l.unitCost) === null) issues.push('cost_invalid');
    if (issues.length) out[i] = issues;
  });
  return out;
}

/** Σ quantity × cost of the lines that carry both; `uncosted` counts the valid lines whose cost the server proposes. */
export function estimateLines(lines: readonly LineDraft[]): { total: string; uncosted: number } {
  const values: string[] = [];
  let uncosted = 0;
  for (const l of lines) {
    const q = quantityOf(l.quantity, true);
    if (q === null) continue;
    const c = costOf(l.unitCost);
    if (c === undefined) uncosted++;
    else if (c !== null) values.push(fromBig(parseDecimal(q)!.times(parseDecimal(c)!)));
  }
  return { total: sumDecimals(values), uncosted };
}

/** Lines of an order request; call only when `lineIssues` found none. */
export function toPurchaseLines(lines: readonly LineDraft[]): PurchaseLineInput[] {
  return lines.map((l) => {
    const line: PurchaseLineInput = {
      variant_id: l.variantId,
      quantity_ordered: quantityOf(l.quantity)!,
    };
    const cost = costOf(l.unitCost);
    if (cost) line.unit_cost = cost;
    return line;
  });
}

/** Lines of a receipt request (`po_line_id` on an order receipt, else `variant_id`); call only without issues. */
export function toReceiptLines(lines: readonly LineDraft[]): ReceiptLineInput[] {
  return lines.map((l) => {
    const line: ReceiptLineInput = l.poLineId
      ? { po_line_id: l.poLineId, quantity: quantityOf(l.quantity, true)! }
      : { variant_id: l.variantId, quantity: quantityOf(l.quantity, true)! };
    const cost = costOf(l.unitCost);
    if (cost) line.unit_cost = cost;
    return line;
  });
}

/** Drafts of the lines of an order, with the order's cost (so an unchanged line keeps it). */
export function orderLineDrafts(lines: readonly PurchaseOrderLine[]): LineDraft[] {
  return lines.map((l) => ({
    variantId: l.variant_id,
    poLineId: null,
    sku: l.sku,
    name: l.display_name,
    quantity: trimDecimal(l.quantity_ordered),
    unitCost: trimDecimal(l.unit_cost),
  }));
}

/** Drafts of the lines of a receipt, with their cost. */
export function receiptLineDrafts(lines: readonly GoodsReceiptLine[]): LineDraft[] {
  return lines.map((l) => ({
    variantId: l.variant_id,
    poLineId: l.po_line_id,
    sku: l.sku,
    name: l.display_name,
    quantity: trimDecimal(l.quantity),
    unitCost: trimDecimal(l.unit_cost),
  }));
}

/** Whether the drafts say something other than the lines they started from (order, quantity or cost). */
export function linesChanged(
  drafts: readonly LineDraft[],
  original: readonly LineDraft[],
): boolean {
  if (drafts.length !== original.length) return true;
  return drafts.some((d, i) => {
    const o = original[i];
    return (
      d.variantId !== o.variantId ||
      d.poLineId !== o.poLineId ||
      quantityOf(d.quantity, true) !== quantityOf(o.quantity, true) ||
      costOf(d.unitCost) !== costOf(o.unitCost)
    );
  });
}

const lineKey = (l: LineDraft): string => l.poLineId ?? l.variantId;

/**
 * The user's line edits (made against `baseline`) applied on top of `server`, a newer revision: lines the user changed
 * or added take the user's version, lines the user removed go away, and every other line keeps the server's, so a
 * change someone else made to a line the user did not touch survives.
 */
export function mergeLineEdits(
  server: readonly LineDraft[],
  typed: readonly LineDraft[],
  baseline: readonly LineDraft[],
): LineDraft[] {
  const before = new Map(baseline.map((l) => [lineKey(l), l]));
  const mine = new Map(typed.map((l) => [lineKey(l), l]));
  const edited = (l: LineDraft): boolean => {
    const b = before.get(lineKey(l));
    return !b || linesChanged([l], [b]);
  };
  const out = server
    .filter((l) => !(before.has(lineKey(l)) && !mine.has(lineKey(l))))
    .map((l) => {
      const m = mine.get(lineKey(l));
      return m && edited(m) ? m : l;
    });
  const present = new Set(out.map(lineKey));
  for (const l of typed) if (!present.has(lineKey(l)) && edited(l)) out.push(l);
  return out;
}

/**
 * SKUs of the lines both the user and the server changed (each differently from `baseline`): `mergeLineEdits` keeps
 * the user's version of those, so the user is told which ones to check against what someone else saved.
 */
export function conflictingLines(
  server: readonly LineDraft[],
  typed: readonly LineDraft[],
  baseline: readonly LineDraft[],
): string[] {
  const before = new Map(baseline.map((l) => [lineKey(l), l]));
  const theirs = new Map(server.map((l) => [lineKey(l), l]));
  return typed
    .filter((l) => {
      const b = before.get(lineKey(l));
      const t = theirs.get(lineKey(l));
      return (
        !!b && !!t && linesChanged([l], [b]) && linesChanged([t], [b]) && linesChanged([l], [t])
      );
    })
    .map((l) => l.sku);
}

/** More lines than an order or a receipt takes (it can happen when edits are merged into a newer revision). */
export const tooManyLines = (lines: readonly LineDraft[]): boolean =>
  lines.length > PURCHASE_LIMITS.lines;

/** `"12.500"` -> `"12.5"`, `"3.0000"` -> `"3"`: a decimal as the user would type it. */
export function trimDecimal(v: string): string {
  return v.includes('.') ? v.replace(/\.?0+$/, '') : v;
}

// --- order header -----------------------------------------------------------------------------------------------

/** Header of the order form. `branchId` null lets the server use the token's branch. */
export interface OrderHeaderValue {
  supplierId: string | null;
  branchId: string | null;
  /** `YYYY-MM-DD` or "". */
  expectedAt: string;
  note: string;
}

export function orderHeaderValue(o: PurchaseOrder | null): OrderHeaderValue {
  return {
    supplierId: o?.supplier_id ?? null,
    branchId: o?.branch_id ?? null,
    expectedAt: o?.expected_at ?? '',
    note: o?.note ?? '',
  };
}

/** `POST /purchase-orders`; call with a supplier and valid lines. */
export function toCreateOrder(
  h: OrderHeaderValue,
  lines: readonly LineDraft[],
): CreatePurchaseOrderRequest {
  const body: CreatePurchaseOrderRequest = {
    supplier_id: h.supplierId!,
    lines: toPurchaseLines(lines),
  };
  if (h.branchId) body.branch_id = h.branchId;
  if (h.expectedAt) body.expected_at = h.expectedAt;
  if (h.note.trim()) body.note = h.note.trim();
  return body;
}

/**
 * `PATCH /purchase-orders/{id}` with what changed, or `null`. An emptied note travels as "" (cleared); the expected
 * date cannot be cleared through the API, so an emptied one keeps the stored date (`expectedCleared`).
 */
export function toUpdateOrder(
  h: OrderHeaderValue,
  o: PurchaseOrder,
): UpdatePurchaseOrderRequest | null {
  const before = orderHeaderValue(o);
  const body: UpdatePurchaseOrderRequest = {};
  if (h.supplierId && h.supplierId !== before.supplierId) body.supplier_id = h.supplierId;
  if (h.branchId && h.branchId !== before.branchId) body.branch_id = h.branchId;
  if (h.expectedAt && h.expectedAt !== before.expectedAt) body.expected_at = h.expectedAt;
  if (h.note.trim() !== before.note) body.note = h.note.trim();
  return Object.keys(body).length ? body : null;
}

/** The user emptied an expected date the order has: the API keeps it (a missing field stays). */
export const expectedCleared = (h: OrderHeaderValue, o: PurchaseOrder): boolean =>
  !h.expectedAt && !!o.expected_at;
