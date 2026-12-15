// SPDX-License-Identifier: AGPL-3.0-or-later
import { SaleLine } from './sale.models';

/**
 * Splits the lines of a sale into regular lines and the modifier sub-lines of each (CAT-05), keyed by parent id and
 * kept in line order. A sub-line whose parent is missing is shown as a regular line, so no amount is hidden.
 */
export function groupModifierLines(lines: readonly SaleLine[]): {
  parents: SaleLine[];
  modifiers: Map<string, SaleLine[]>;
} {
  const ids = new Set(lines.filter((l) => !l.is_modifier).map((l) => l.id));
  const parents: SaleLine[] = [];
  const modifiers = new Map<string, SaleLine[]>();
  for (const l of lines) {
    const parent = l.is_modifier ? l.parent_line_id : null;
    if (parent && ids.has(parent)) modifiers.set(parent, [...(modifiers.get(parent) ?? []), l]);
    else parents.push(l);
  }
  return { parents, modifiers };
}
