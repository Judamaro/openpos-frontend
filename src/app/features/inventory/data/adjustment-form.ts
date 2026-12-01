// SPDX-License-Identifier: AGPL-3.0-or-later
import { QTY_DECIMALS, fromBig, parseDecimal, sumDecimals } from '@shared/util/decimal';
import { AdjustmentReason, CreateAdjustmentRequest, ReasonDirection } from './models';

/** Minimum length of the note when the reason requires one (INV-01 RN-2). */
export const NOTE_MIN_LENGTH = 10;

export type LineSign = 1 | -1;

export interface LineDraft {
  variantId: string;
  /** `+` adds stock, `-` removes it. */
  sign: LineSign;
  /** Magnitude typed by the user (positive, up to 3 decimals). */
  quantity: string;
  /** Unit cost of an entry (optional; empty = average cost). */
  unitCost: string | null;
}

export type LineIssue = 'quantity_invalid' | 'direction_mismatch' | 'cost_invalid' | 'duplicate';
export type FormIssue = 'reason_required' | 'note_required' | 'lines_required';

export interface AdjustmentIssues {
  form: FormIssue[];
  /** Issues per line index. */
  lines: Record<number, LineIssue[]>;
}

/** Signed delta (3 decimals) of a line, or `null` when the quantity is not a positive number of at most 3 decimals. */
export function lineDelta(line: Pick<LineDraft, 'sign' | 'quantity'>): string | null {
  const q = parseDecimal(line.quantity);
  if (!q || q.lte(0) || !q.round(QTY_DECIMALS).eq(q)) return null;
  return fromBig(q.times(line.sign), QTY_DECIMALS);
}

/** Whether a reason of this direction accepts a delta of this sign. */
export function directionAllows(direction: ReasonDirection, delta: string): boolean {
  const d = parseDecimal(delta);
  if (!d || d.eq(0)) return false;
  return direction === 'BOTH' || (direction === 'IN' ? d.gt(0) : d.lt(0));
}

/** The direction a reason restricts the line sign to, or `null` for both. */
export function forcedSign(direction: ReasonDirection | undefined): LineSign | null {
  return direction === 'IN' ? 1 : direction === 'OUT' ? -1 : null;
}

/** Note needed by the reason and missing/too short. */
export function noteMissing(reason: AdjustmentReason | undefined, note: string): boolean {
  return !!reason?.requires_note && note.trim().length < NOTE_MIN_LENGTH;
}

export function validateAdjustment(
  reason: AdjustmentReason | undefined,
  note: string,
  lines: readonly LineDraft[],
): AdjustmentIssues {
  const form: FormIssue[] = [];
  if (!reason) form.push('reason_required');
  else if (noteMissing(reason, note)) form.push('note_required');
  if (lines.length === 0) form.push('lines_required');
  const perLine: Record<number, LineIssue[]> = {};
  const seen = new Set<string>();
  lines.forEach((l, i) => {
    const issues: LineIssue[] = [];
    const delta = lineDelta(l);
    if (delta === null) issues.push('quantity_invalid');
    else if (reason && !directionAllows(reason.direction, delta)) issues.push('direction_mismatch');
    if (l.unitCost !== null && l.unitCost !== '') {
      const c = parseDecimal(l.unitCost);
      if (!c || c.lt(0)) issues.push('cost_invalid');
    }
    if (seen.has(l.variantId)) issues.push('duplicate');
    seen.add(l.variantId);
    if (issues.length) perLine[i] = issues;
  });
  return { form, lines: perLine };
}

export const hasIssues = (i: AdjustmentIssues): boolean =>
  i.form.length > 0 || Object.keys(i.lines).length > 0;

/**
 * Estimated value (sum of |qty| x cost) of the lines that carry a cost. Lines without a cost use the average cost
 * on the server, so the real value can be higher.
 */
export function estimateTotal(lines: readonly LineDraft[]): { total: string; uncosted: number } {
  const values: string[] = [];
  let uncosted = 0;
  for (const l of lines) {
    const q = parseDecimal(l.quantity);
    // Exits leave at the average cost (the server ignores a typed cost), so only entries can be priced here.
    const c = l.sign === 1 && l.unitCost ? parseDecimal(l.unitCost) : null;
    if (!q || q.lte(0)) continue;
    if (!c) uncosted++;
    else values.push(fromBig(q.times(c)));
  }
  return { total: sumDecimals(values), uncosted };
}

function costOf(raw: string | null): string | null {
  const c = parseDecimal(raw);
  return c ? fromBig(c) : null;
}

/** Request body; call only when `validateAdjustment` found no issues. */
export function buildAdjustmentRequest(args: {
  id: string;
  branchId: string | null;
  reasonCode: string;
  note: string;
  lines: readonly LineDraft[];
  post: boolean;
}): CreateAdjustmentRequest {
  return {
    id: args.id,
    branch_id: args.branchId,
    reason_code: args.reasonCode,
    note: args.note.trim() || null,
    lines: args.lines.map((l) => ({
      variant_id: l.variantId,
      quantity_delta: lineDelta(l) as string,
      unit_cost: l.sign === 1 ? costOf(l.unitCost) : null,
    })),
    post: args.post,
  };
}
