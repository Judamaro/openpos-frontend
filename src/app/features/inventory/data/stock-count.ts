// SPDX-License-Identifier: AGPL-3.0-or-later
import { parseDecimal } from '@shared/util/decimal';
import { StockCount, StockCountLine } from './models';

/** A counted quantity as sent: 0 or more, at most 3 decimals (`"2.500"`); null when the text is not one. */
export function countQuantity(text: string | null | undefined): string | null {
  const big = parseDecimal(text);
  if (!big || big.lt(0) || big.round(3).cmp(big) !== 0) return null;
  return big.toFixed(3);
}

/** Expected quantities and differences are hidden while the count is OPEN for callers that cannot approve counts. */
export function isBlind(count: Pick<StockCount, 'status'>, canApprove: boolean): boolean {
  return count.status === 'OPEN' && !canApprove;
}

/**
 * Merges recorded lines into the loaded ones: known lines are replaced; new ones are appended only when every page
 * is loaded (otherwise they show up when the next page arrives).
 */
export function mergeCountLines(
  loaded: StockCountLine[],
  updated: StockCountLine[],
  complete: boolean,
): StockCountLine[] {
  const byId = new Map(updated.map((l) => [l.id, l]));
  const merged = loaded.map((l) => byId.get(l.id) ?? l);
  if (!complete) return merged;
  const known = new Set(loaded.map((l) => l.id));
  return [...merged, ...updated.filter((l) => !known.has(l.id))];
}

export const COUNT_STATUSES = ['OPEN', 'SUBMITTED', 'POSTED', 'CANCELLED'] as const;
