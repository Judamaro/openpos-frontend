// SPDX-License-Identifier: AGPL-3.0-or-later
import Big from 'big.js';
import { SaleLine, SplitSaleRequest } from '@shared/sales/sale.models';
import { QTY_DECIMALS, fromBig, parseDecimal, toBig } from '@shared/util/decimal';

/** Backend limits of a split (`Sale.MinSplitParts`, `MaxSplitParts`). */
export const SPLIT_PARTS = { min: 2, max: 10 } as const;

/** The quantities of each part, by line id, as typed ("" = nothing). `grid[part][lineId]`. */
export type SplitGrid = Record<string, string>[];

export type SplitIssue =
  | { kind: 'line'; lineId: string; code: 'invalid' | 'whole' | 'mismatch'; assigned: string }
  | { kind: 'part'; part: number; code: 'empty' };

/** The lines a split assigns: modifier sub-lines follow their parent. */
export const splittableLines = (lines: readonly SaleLine[]): SaleLine[] =>
  lines.filter((l) => !l.is_modifier);

/** An empty grid of `parts` parts. */
export const emptyGrid = (parts: number): SplitGrid => Array.from({ length: parts }, () => ({}));

/**
 * Every line divided as evenly as its unit allows: a line sold by unit gives each part the same whole quantity and
 * the leftover units, one each, to the next parts in turn (the turn carries over from one line to the next, so single
 * items spread over the parts instead of piling on the first); a weighed line divides to 3 decimals with the residue on
 * the last part.
 */
export function equalSplit(lines: readonly SaleLine[], parts: number): SplitGrid {
  const grid = emptyGrid(parts);
  let turn = 0; // the part that gets the next leftover unit
  for (const l of splittableLines(lines)) {
    const q = parseDecimal(l.quantity) ?? new Big(0);
    if (l.sell_by === 'UNIT') {
      const units = Number(q.toFixed(0));
      const each = Math.floor(units / parts);
      const extra = units - each * parts;
      grid.forEach((p, i) => {
        const n = each + ((i - turn + parts) % parts < extra ? 1 : 0);
        if (n > 0) p[l.id] = String(n);
      });
      turn = (turn + extra) % parts;
    } else {
      const each = q.div(parts).round(QTY_DECIMALS, Big.roundDown);
      const last = q.minus(each.times(parts - 1));
      grid.forEach((p, i) => {
        const v = i === parts - 1 ? last : each;
        if (v.gt(0)) p[l.id] = trim(fromBig(v, QTY_DECIMALS));
      });
    }
  }
  return grid;
}

/** Each line whole to the part chosen for it (`target[lineId]`, default the first part). */
export function wholeLineSplit(
  lines: readonly SaleLine[],
  parts: number,
  target: Record<string, number>,
): SplitGrid {
  const grid = emptyGrid(parts);
  for (const l of splittableLines(lines)) {
    const i = Math.min(Math.max(target[l.id] ?? 0, 0), parts - 1);
    grid[i][l.id] = trim(l.quantity);
  }
  return grid;
}

/** What is wrong with the grid: a quantity that is not valid, lines that do not add up, parts without lines. */
export function splitIssues(lines: readonly SaleLine[], grid: SplitGrid): SplitIssue[] {
  const issues: SplitIssue[] = [];
  for (const l of splittableLines(lines)) {
    let sum = new Big(0);
    let bad: 'invalid' | 'whole' | null = null;
    for (const p of grid) {
      const raw = (p[l.id] ?? '').trim();
      if (!raw) continue;
      const q = parseDecimal(raw);
      if (!q || q.lt(0) || !q.round(QTY_DECIMALS).eq(q)) bad ??= 'invalid';
      else if (l.sell_by === 'UNIT' && !q.round(0).eq(q)) bad ??= 'whole';
      else sum = sum.plus(q);
    }
    const assigned = fromBig(sum, QTY_DECIMALS);
    if (bad) issues.push({ kind: 'line', lineId: l.id, code: bad, assigned });
    else if (!sum.eq(parseDecimal(l.quantity) ?? new Big(0)))
      issues.push({ kind: 'line', lineId: l.id, code: 'mismatch', assigned });
  }
  grid.forEach((p, part) => {
    const any = splittableLines(lines).some((l) => {
      const q = parseDecimal((p[l.id] ?? '').trim());
      return !!q && q.gt(0);
    });
    if (!any) issues.push({ kind: 'part', part, code: 'empty' });
  });
  return issues;
}

/** The total of a line with its modifier sub-lines, which follow it. */
export function lineWithExtras(lines: readonly SaleLine[], line: SaleLine): Big {
  return lines
    .filter((l) => l.id === line.id || (l.is_modifier && l.parent_line_id === line.id))
    .reduce((sum, l) => sum.plus(toBig(l.total)), new Big(0));
}

/** The total of each part: the share of every line that its quantity takes. What is not a valid quantity counts as 0. */
export function splitTotals(
  lines: readonly SaleLine[],
  grid: SplitGrid,
  minorUnits: number,
): string[] {
  return grid.map((p) =>
    fromBig(
      splittableLines(lines).reduce((sum, l) => {
        const q = parseDecimal((p[l.id] ?? '').trim());
        const all = toBig(l.quantity);
        if (!q || q.lte(0) || all.lte(0)) return sum;
        const share = lineWithExtras(lines, l).times(q).div(all);
        return sum.plus(share.round(minorUnits, Big.roundHalfUp));
      }, new Big(0)),
    ),
  );
}

/** The request body; call only when `splitIssues` found none. Zero quantities are left out. */
export function toSplitRequest(lines: readonly SaleLine[], grid: SplitGrid): SplitSaleRequest {
  return {
    parts: grid.map((p) => ({
      lines: splittableLines(lines)
        .map((l) => ({ line: l, q: parseDecimal((p[l.id] ?? '').trim()) }))
        .filter((x) => !!x.q && x.q.gt(0))
        .map((x) => ({ line_id: x.line.id, quantity: fromBig(x.q!, QTY_DECIMALS) })),
    })),
  };
}

function trim(v: string): string {
  return v.includes('.') ? v.replace(/\.?0+$/, '') : v;
}
