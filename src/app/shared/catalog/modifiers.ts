// SPDX-License-Identifier: AGPL-3.0-or-later
import { sumDecimals } from '@shared/util/decimal';

export type ModifierStatus = 'ACTIVE' | 'ARCHIVED';

/** `ModifierOptionDto` (CAT-05). */
export interface ModifierOption {
  id: string;
  name: string;
  /** Amount added per unit of the parent line (money string, 0 or more). */
  price_delta: string;
  /** Variant whose stock the option consumes, or null. */
  consumes_variant_id: string | null;
  /** Quantity consumed per unit of the parent line, or null. */
  consumes_quantity: string | null;
  sort_order: number;
  status: ModifierStatus;
}

/** `ModifierGroupDto`: the options come by sort order (archived ones too, except on products and the POS). */
export interface ModifierGroup {
  id: string;
  name: string;
  min_select: number;
  max_select: number;
  status: ModifierStatus;
  options: ModifierOption[];
  version: number;
}

/** Limits enforced by the backend. */
export const MODIFIER_LIMITS = { name: 60, options: 30, groupsPerProduct: 10 } as const;

/** The options a cashier may pick from (archived ones are left out). */
export const activeOptions = (g: ModifierGroup): ModifierOption[] =>
  g.options.filter((o) => o.status === 'ACTIVE');

/** The `catalog.modifiers.rules.*` key that describes how many options a group asks for (params: min, max). */
export function ruleKey(g: Pick<ModifierGroup, 'min_select' | 'max_select'>): string {
  const { min_select: min, max_select: max } = g;
  if (min === max) return 'exactly';
  if (min === 0) return max === 1 ? 'optionalOne' : 'upTo';
  return 'between';
}

/** What is wrong with the options picked for one group, or null when it is satisfied. */
export type GroupProblem = { kind: 'min' | 'max'; n: number } | null;

export function groupProblem(g: ModifierGroup, picked: ReadonlySet<string>): GroupProblem {
  const count = activeOptions(g).filter((o) => picked.has(o.id)).length;
  if (count < g.min_select) return { kind: 'min', n: g.min_select };
  if (count > g.max_select) return { kind: 'max', n: g.max_select };
  return null;
}

/**
 * Toggles an option in the selection. In a single-choice group (`max_select` 1) picking another option replaces the
 * previous one; otherwise an option beyond the maximum is ignored.
 */
export function toggleOption(
  g: ModifierGroup,
  picked: ReadonlySet<string>,
  optionId: string,
): Set<string> {
  const next = new Set(picked);
  if (next.has(optionId)) {
    next.delete(optionId);
    return next;
  }
  const inGroup = activeOptions(g).filter((o) => next.has(o.id));
  if (g.max_select === 1) inGroup.forEach((o) => next.delete(o.id));
  else if (inGroup.length >= g.max_select) return next;
  next.add(optionId);
  return next;
}

/** The ids to send in `modifiers`, in presentation order (group, then option). */
export function selectedIds(
  groups: readonly ModifierGroup[],
  picked: ReadonlySet<string>,
): string[] {
  return groups.flatMap((g) =>
    activeOptions(g)
      .filter((o) => picked.has(o.id))
      .map((o) => o.id),
  );
}

/** The price the picked options add per unit. */
export function selectionDelta(
  groups: readonly ModifierGroup[],
  picked: ReadonlySet<string>,
): string {
  return sumDecimals(
    groups.flatMap((g) =>
      activeOptions(g)
        .filter((o) => picked.has(o.id))
        .map((o) => o.price_delta),
    ),
  );
}

/** Whether the product has groups the cashier has to see before adding it. */
export const hasModifiers = (groups: readonly ModifierGroup[] | null | undefined): boolean =>
  (groups ?? []).some((g) => activeOptions(g).length > 0);
