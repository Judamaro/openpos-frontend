// SPDX-License-Identifier: AGPL-3.0-or-later
import Big from 'big.js';
import { CardBrand, PaymentKind, PaymentRequest } from '@shared/sales/sale.models';
import { fromBig, parseDecimal, toBig } from '@shared/util/decimal';

/** Backend `PaymentPlanner.MaxPayments`. */
export const MAX_PAYMENTS = 5;
/** Backend reference length bounds (`PaymentPlanner`). */
export const MIN_REFERENCE = 4;
export const MAX_REFERENCE = 12;

/** One row of the checkout. For CASH, `amount` is what the customer hands over (tendered); otherwise the charged amount. */
export interface PaymentDraft {
  /** Client UUID v7, stable across retries of the same attempt. */
  id: string;
  methodId: string;
  kind: PaymentKind;
  requiresReference: boolean;
  /** Decimal string typed by the user ("20000", "12500.50") or null when empty. */
  amount: string | null;
  reference: string;
  /** Card rows only (PAG-05). */
  cardBrand?: CardBrand | null;
  /** Card rows only: last four digits, empty when not captured. */
  last4?: string;
}

/** `last4` must be exactly four digits (backend `CompleteSaleCommandValidator`). */
export const LAST4_PATTERN = /^\d{4}$/;

export interface PaymentSummary {
  /** Amount to be covered: sale total plus the cash rounding adjustment when the sale is paid only in cash. */
  payable: string;
  nonCash: string;
  /** Sum of tendered amounts of cash rows. */
  tendered: string;
  /** What cash has to cover: `payable - nonCash` (never negative). */
  cashDue: string;
  /** Still to be covered (never negative). */
  remaining: string;
  /** Change to give back (never negative). */
  change: string;
  /** Non-cash payments above the payable (the backend rejects it: NON_CASH_OVERPAYMENT). */
  overpaid: string;
  hasCash: boolean;
}

const zero = new Big(0);
const positive = (b: Big): Big => (b.lt(0) ? zero : b);

/**
 * Totals of the checkout. `total` is the sale total as reported by the server; `roundingAdjustment` is the cash rounding
 * the server reported for a sale paid entirely in cash (`/pricing/preview`), applied only while no non-cash payment exists
 * (with a mixed payment the server rounds the cash portion at completion).
 */
export function summarizePayments(
  total: string,
  roundingAdjustment: string,
  drafts: readonly PaymentDraft[],
): PaymentSummary {
  const cash = drafts.filter((d) => d.kind === 'CASH');
  const other = drafts.filter((d) => d.kind !== 'CASH');
  const nonCash = other.reduce((s, d) => s.plus(toBig(d.amount)), zero);
  const tendered = cash.reduce((s, d) => s.plus(toBig(d.amount)), zero);
  const adjustment = nonCash.eq(0) ? toBig(roundingAdjustment) : zero;
  const payable = toBig(total).plus(cash.length > 0 ? adjustment : zero);
  const cashDue = positive(payable.minus(nonCash));
  const covered = nonCash.plus(tendered);
  return {
    payable: fromBig(payable),
    nonCash: fromBig(nonCash),
    tendered: fromBig(tendered),
    cashDue: fromBig(cashDue),
    remaining: fromBig(positive(payable.minus(covered))),
    change: fromBig(cash.length > 0 ? positive(tendered.minus(cashDue)) : zero),
    overpaid: fromBig(positive(nonCash.minus(payable))),
    hasCash: cash.length > 0,
  };
}

export type PaymentIssue =
  | 'empty'
  | 'tooMany'
  | 'amount'
  | 'reference'
  | 'last4'
  | 'insufficient'
  | 'overpaid'
  | 'cashNotNeeded'
  | 'fullyPaid'
  /** The change is implausible and the cashier has not confirmed it (`isUnlikelyChange`). */
  | 'unlikelyChange';

/** The checks of each row, shared by a sale and a layaway. */
export function validateRows(drafts: readonly PaymentDraft[]): PaymentIssue | null {
  if (drafts.length === 0) return 'empty';
  if (drafts.length > MAX_PAYMENTS) return 'tooMany';
  for (const d of drafts) {
    const a = parseDecimal(d.amount);
    if (!a || a.lte(0)) return 'amount';
    const ref = d.reference.trim();
    const needs = d.requiresReference || d.kind === 'TRANSFER';
    if (needs && (ref.length < MIN_REFERENCE || ref.length > MAX_REFERENCE)) return 'reference';
    const last4 = d.kind === 'CARD' ? (d.last4 ?? '').trim() : '';
    if (last4 && !LAST4_PATTERN.test(last4)) return 'last4';
  }
  return null;
}

/** Client-side validation mirroring `PaymentPlanner`; the server stays the authority. Returns the first issue or null. */
export function validatePayments(
  drafts: readonly PaymentDraft[],
  summary: PaymentSummary,
): PaymentIssue | null {
  const row = validateRows(drafts);
  if (row) return row;
  if (toBig(summary.overpaid).gt(0)) return 'overpaid';
  if (summary.hasCash && toBig(summary.cashDue).lte(0)) return 'cashNotNeeded';
  if (toBig(summary.remaining).gt(0)) return 'insufficient';
  return null;
}

/**
 * PAG-03, mirroring `PaymentPlanner.PlanInstallment`: payments on a layaway may leave a balance. A `deposit` (the one
 * that starts the layaway) must leave one: covering the whole sale is a normal checkout (`fullyPaid`). A `payment`
 * that reaches the balance completes the sale. The minimum deposit is checked by the server (DEPOSIT_TOO_LOW).
 */
export function validateInstallment(
  drafts: readonly PaymentDraft[],
  summary: PaymentSummary,
  kind: 'deposit' | 'payment',
): PaymentIssue | null {
  const row = validateRows(drafts);
  if (row) return row;
  if (toBig(summary.overpaid).gt(0)) return 'overpaid';
  if (summary.hasCash && toBig(summary.cashDue).lte(0)) return 'cashNotNeeded';
  if (kind === 'deposit' && toBig(summary.remaining).lte(0)) return 'fullyPaid';
  return null;
}

/**
 * Wire payments: non-cash `amount` as typed; cash `amount` = the part of the due amount that row covers (never above what
 * was handed over) and `tendered_amount` = what was handed over. All decimals are strings ([MoneyString] in the backend).
 */
export function toPaymentRequests(
  drafts: readonly PaymentDraft[],
  summary: PaymentSummary,
): PaymentRequest[] {
  let cashLeft = toBig(summary.cashDue);
  return drafts.map((d) => {
    const typed = toBig(d.amount);
    const reference = d.reference.trim();
    if (d.kind === 'CASH') {
      const covers = typed.lt(cashLeft) ? typed : cashLeft;
      cashLeft = cashLeft.minus(covers);
      return {
        id: d.id,
        method_id: d.methodId,
        amount: fromBig(covers.gt(0) ? covers : typed),
        tendered_amount: fromBig(typed),
      };
    }
    const card = d.kind === 'CARD';
    const last4 = card ? (d.last4 ?? '').trim() : '';
    return {
      id: d.id,
      method_id: d.methodId,
      amount: fromBig(typed),
      ...(reference ? { reference } : {}),
      ...(card && d.cardBrand ? { card_brand: d.cardBrand } : {}),
      ...(last4 ? { last4 } : {}),
    };
  });
}

/**
 * Change nobody would be given: above the largest bill the customer would simply have handed over one bill less, so the
 * amount received is almost surely a slip (a digit too many, a scanned code). `bills` are the values of the currency's
 * bills; without them, ten times what is due counts as a slip.
 */
export function isUnlikelyChange(summary: PaymentSummary, bills: readonly string[]): boolean {
  const change = toBig(summary.change);
  if (change.lte(0)) return false;
  const largest = bills.reduce((max, b) => (toBig(b).gt(max) ? toBig(b) : max), zero);
  return largest.gt(0) ? change.gt(largest) : change.gt(toBig(summary.cashDue).times(10));
}

/** Suggested amount for a NEW row: what is still missing. */
export function suggestedAmount(summary: PaymentSummary): string | null {
  return toBig(summary.remaining).gt(0) ? summary.remaining : null;
}
