// SPDX-License-Identifier: AGPL-3.0-or-later
import Big from 'big.js';
import {
  MONEY_DECIMALS,
  compareDecimals,
  fromBig,
  parseDecimal,
  subDecimals,
} from '@shared/util/decimal';
import { BreakdownLine } from './models';

/** Count per denomination, keyed by the denomination value string (as the API returns it). */
export type DenominationCounts = Record<string, number>;

/** Sanitises a typed count: non-negative integer. */
export const normalizeCount = (n: unknown): number => {
  const v = typeof n === 'number' ? n : Number(n);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
};

/** Total of a cash count (`sum(value x count)`) as a money string, with big.js (no floats). */
export function countTotal(counts: DenominationCounts): string {
  let total = new Big(0);
  for (const [value, count] of Object.entries(counts)) {
    const v = parseDecimal(value);
    if (v) total = total.plus(v.times(normalizeCount(count)));
  }
  return fromBig(total, MONEY_DECIMALS);
}

/** Breakdown lines for the API: only denominations with a count > 0, values as money strings. */
export function toBreakdownLines(counts: DenominationCounts): BreakdownLine[] {
  return Object.entries(counts)
    .map(([value, count]) => ({
      value: fromBig(parseDecimal(value) ?? new Big(0)),
      count: normalizeCount(count),
    }))
    .filter((l) => l.count > 0 && compareDecimals(l.value, '0') > 0);
}

/** Difference counted - expected and whether it is beyond the tolerance (`|difference| > tolerance`, as the backend). */
export function closeDifference(
  expected: string,
  counted: string,
  tolerance: string,
): { difference: string; outOfTolerance: boolean } {
  const difference = subDecimals(counted, expected);
  const abs = parseDecimal(difference)?.abs() ?? new Big(0);
  return { difference, outOfTolerance: abs.gt(parseDecimal(tolerance) ?? 0) };
}

export type DifferenceKind = 'exact' | 'surplus' | 'shortage';

export function differenceKind(difference: string): DifferenceKind {
  const c = compareDecimals(difference, '0');
  return c === 0 ? 'exact' : c > 0 ? 'surplus' : 'shortage';
}
