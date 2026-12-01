// SPDX-License-Identifier: AGPL-3.0-or-later
import { TaxRateType } from './models';

/** `"19.000000"` -> `"19"`, `"8.500000"` -> `"8.5"` (trailing zeros trimmed; the rate is already in percent units). */
export function trimRate(rate: string): string {
  if (!rate.includes('.')) return rate;
  return rate.replace(/0+$/, '').replace(/\.$/, '');
}

/** Percent rate as `19 %`; fixed-per-unit rates keep the plain amount (format as money in the view). */
export function formatRate(rate: string, type: TaxRateType): string {
  return type === 'PERCENT' ? `${trimRate(rate)} %` : trimRate(rate);
}

/** Normalizes user input (`,` or `.`) to the 6-decimal string the API expects; `null` if not a number. */
export function toRateString(input: string | number | null): string | null {
  if (input === null) return null;
  const text = String(input).trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const [int, frac = ''] = text.split('.');
  return `${int}.${frac.padEnd(6, '0').slice(0, 6)}`;
}

/** Moves `list[index]` by `delta` positions (profile rate order matters for compound taxes). */
export function moveItem<T>(list: readonly T[], index: number, delta: number): T[] {
  const target = index + delta;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return [...list];
  const copy = [...list];
  const [item] = copy.splice(index, 1);
  copy.splice(target, 0, item);
  return copy;
}
