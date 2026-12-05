// SPDX-License-Identifier: AGPL-3.0-or-later
import { ProductOption, SetOptionsRequest, Variant } from './models';

/** Backend limits of `PUT /products/{id}/options` and `POST /products/{id}/variants`. */
export const MAX_OPTIONS = 3;
export const MAX_OPTION_VALUES = 50;
export const MAX_VARIANTS = 100;

/** One axis as the options dialog edits it: ids are kept so a rename never reads as remove + add. */
export interface OptionDraft {
  id?: string;
  name: string;
  values: { id?: string; value: string }[];
}

export function toOptionDrafts(options: readonly ProductOption[]): OptionDraft[] {
  return [...options]
    .sort((a, b) => a.position - b.position)
    .map((o) => ({
      id: o.id,
      name: o.name,
      values: [...o.values]
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((v) => ({ id: v.id, value: v.value })),
    }));
}

/** Trims names and values and drops blank values; the order of the drafts is the order sent. */
export function toSetOptionsRequest(drafts: readonly OptionDraft[]): SetOptionsRequest {
  return {
    options: drafts.map((d) => ({
      ...(d.id ? { id: d.id } : {}),
      name: d.name.trim(),
      values: d.values
        .map((v) => ({ ...(v.id ? { id: v.id } : {}), value: v.value.trim() }))
        .filter((v) => v.value !== ''),
    })),
  };
}

export type OptionDraftProblem =
  | 'tooMany'
  | 'nameRequired'
  | 'nameDuplicate'
  | 'valuesRequired'
  | 'valuesTooMany'
  | 'valueDuplicate';

/** Client-side check mirroring the backend rules; null when the drafts can be sent. */
export function validateOptionDrafts(drafts: readonly OptionDraft[]): OptionDraftProblem | null {
  if (drafts.length > MAX_OPTIONS) return 'tooMany';
  const names = new Set<string>();
  for (const d of drafts) {
    const name = d.name.trim().toLocaleLowerCase();
    if (!name) return 'nameRequired';
    if (names.has(name)) return 'nameDuplicate';
    names.add(name);
    const values = d.values.map((v) => v.value.trim().toLocaleLowerCase()).filter((v) => v);
    if (!values.length) return 'valuesRequired';
    if (values.length > MAX_OPTION_VALUES) return 'valuesTooMany';
    if (new Set(values).size !== values.length) return 'valueDuplicate';
  }
  return null;
}

/** Number of combinations of option values that have no variant yet (archived variants count as taken). */
export function missingCombinations(
  options: readonly ProductOption[],
  variants: readonly Variant[],
): number {
  if (!options.length) return 0;
  const total = options.reduce((n, o) => n * o.values.length, 1);
  const taken = new Set(
    variants
      .filter((v) => (v.option_values ?? []).length === options.length)
      .map((v) => comboKey((v.option_values ?? []).map((ov) => ov.value_id))),
  );
  return Math.max(0, total - taken.size);
}

const comboKey = (valueIds: readonly string[]): string => [...valueIds].sort().join('|');

/** True when two `{ axis: value }` maps hold the same pairs, whatever their key order. */
export function sameOptionValues(a: Record<string, string>, b: Record<string, string>): boolean {
  const ka = Object.keys(a);
  return (
    ka.length === Object.keys(b).length && ka.every((k) => Object.hasOwn(b, k) && a[k] === b[k])
  );
}

/** `{ axis name: value text }` of a variant, the shape `option_values` travels in. */
export function optionValuesOf(v: Variant): Record<string, string> {
  return Object.fromEntries((v.option_values ?? []).map((ov) => [ov.option, ov.value]));
}

/** Label of a variant: its option values ("M / Rojo"), else its suffix, else its SKU. */
export function variantLabel(v: Variant, options: readonly ProductOption[] = []): string {
  const values = v.option_values ?? [];
  if (values.length) {
    const position = new Map(options.map((o) => [o.id, o.position]));
    return [...values]
      .sort((a, b) => (position.get(a.option_id) ?? 0) - (position.get(b.option_id) ?? 0))
      .map((ov) => ov.value)
      .join(' / ');
  }
  return v.name_suffix || v.sku;
}

/** Default first, then active before archived, then by label. */
export function sortVariants(
  variants: readonly Variant[],
  options: readonly ProductOption[] = [],
): Variant[] {
  return [...variants].sort(
    (a, b) =>
      Number(b.is_default) - Number(a.is_default) ||
      Number(a.status !== 'ACTIVE') - Number(b.status !== 'ACTIVE') ||
      variantLabel(a, options).localeCompare(variantLabel(b, options)),
  );
}
