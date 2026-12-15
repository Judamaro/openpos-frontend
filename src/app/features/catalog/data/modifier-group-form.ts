// SPDX-License-Identifier: AGPL-3.0-or-later
import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import { MODIFIER_LIMITS, ModifierGroup } from '@shared/catalog/modifiers';
import { parseDecimal, toFixedDecimal } from '@shared/util/decimal';
import {
  CreateModifierGroupRequest,
  ModifierOptionRequest,
  UpdateModifierGroupRequest,
} from './models';

/** One option row of the group editor. */
export interface OptionRow {
  /** Id of an existing option; null for a new one. */
  id: string | null;
  name: string;
  price_delta: string | null;
  consumes_variant_id: string | null;
  consumes_quantity: string;
}

/** The raw value of the group editor. */
export interface GroupFormValue {
  name: string;
  min_select: number | null;
  max_select: number | null;
  options: OptionRow[];
}

/** The editor rows of a group: only its active options (archived ones stay archived when it is saved). */
export function toGroupForm(g: ModifierGroup | null): GroupFormValue {
  if (!g) return { name: '', min_select: 0, max_select: 1, options: [] };
  return {
    name: g.name,
    min_select: g.min_select,
    max_select: g.max_select,
    options: g.options
      .filter((o) => o.status === 'ACTIVE')
      .map((o) => ({
        id: o.id,
        name: o.name,
        price_delta: o.price_delta,
        consumes_variant_id: o.consumes_variant_id,
        consumes_quantity: o.consumes_quantity ?? '',
      })),
  };
}

function toOption(row: OptionRow, i: number): ModifierOptionRequest {
  const consumes = row.consumes_variant_id;
  return {
    ...(row.id ? { id: row.id } : {}),
    name: row.name.trim(),
    price_delta: toFixedDecimal(row.price_delta ?? '0') ?? '0.0000',
    consumes_variant_id: consumes,
    consumes_quantity: consumes ? toFixedDecimal(row.consumes_quantity, 3) : null,
    sort_order: i + 1,
  };
}

export function toCreateRequest(id: string, v: GroupFormValue): CreateModifierGroupRequest {
  return {
    id,
    name: v.name.trim(),
    min_select: v.min_select ?? 0,
    max_select: v.max_select ?? 1,
    options: v.options.map(toOption),
  };
}

/**
 * The PATCH body: only what changed. The options travel whole (they replace the current ones) as soon as any of them
 * changed, was added, removed or moved. `null` means there is nothing to send.
 */
export function toUpdateRequest(
  g: ModifierGroup,
  v: GroupFormValue,
): UpdateModifierGroupRequest | null {
  const body: UpdateModifierGroupRequest = {};
  if (v.name.trim() !== g.name) body.name = v.name.trim();
  if ((v.min_select ?? 0) !== g.min_select) body.min_select = v.min_select ?? 0;
  if ((v.max_select ?? 1) !== g.max_select) body.max_select = v.max_select ?? 1;
  const next = v.options.map(toOption);
  const current = toGroupForm(g).options.map(toOption);
  if (JSON.stringify(next) !== JSON.stringify(current)) body.options = next;
  return Object.keys(body).length ? body : null;
}

/** A price delta of 0 or more (empty counts as 0). */
export const nonNegativeMoney: ValidatorFn = (c: AbstractControl): ValidationErrors | null => {
  const v = c.value as string | null;
  if (v === null || v === '') return null;
  const big = parseDecimal(v);
  return big && big.gte(0) ? null : { nonNegative: true };
};

/** A consumed quantity greater than 0 with at most 3 decimals. */
export const consumedQuantity: ValidatorFn = (c: AbstractControl): ValidationErrors | null => {
  const raw = String(c.value ?? '')
    .trim()
    .replace(',', '.');
  if (!raw) return { required: true };
  const big = parseDecimal(raw);
  if (!big || big.lte(0)) return { positive: true };
  return (raw.split('.')[1]?.length ?? 0) > 3 ? { decimals: true } : null;
};

/** Problems of the group as a whole, checked before sending (the backend checks them too). */
export type GroupShapeProblem =
  'noOptions' | 'tooManyOptions' | 'maxBelowOne' | 'minAboveMax' | 'minAboveOptions';

export function groupShapeProblem(v: GroupFormValue): GroupShapeProblem | null {
  const min = v.min_select ?? 0;
  const max = v.max_select ?? 0;
  if (!v.options.length) return 'noOptions';
  if (v.options.length > MODIFIER_LIMITS.options) return 'tooManyOptions';
  if (max < 1) return 'maxBelowOne';
  if (min > max) return 'minAboveMax';
  if (min > v.options.length) return 'minAboveOptions';
  return null;
}
