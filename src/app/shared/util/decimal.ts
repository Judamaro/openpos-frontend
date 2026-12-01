// SPDX-License-Identifier: AGPL-3.0-or-later
import Big from 'big.js';

/** Backend scales: money 4, quantity 3, rate 6. Decimals always travel as strings. */
export const MONEY_DECIMALS = 4;
export const QTY_DECIMALS = 3;
export const RATE_DECIMALS = 6;

export const DECIMAL_RE = /^-?\d+(\.\d+)?$/;

/** Accepts `"1234.5"` or `"1234,5"` (typed by the user); returns null when invalid. */
export function parseDecimal(input: string | null | undefined): Big | null {
  if (input === null || input === undefined) return null;
  const s = input.trim().replace(',', '.');
  return DECIMAL_RE.test(s) ? new Big(s) : null;
}

export const toBig = (v: string | null | undefined): Big => parseDecimal(v ?? '0') ?? new Big(0);

/** Big -> string with exactly `decimals` places (half-up). */
export const fromBig = (b: Big, decimals = MONEY_DECIMALS): string =>
  b.round(decimals, Big.roundHalfUp).toFixed(decimals);

/** Normalises a decimal string to a fixed number of places (`"11900"` -> `"11900.0000"`). Invalid input -> null. */
export function toFixedDecimal(
  v: string | null | undefined,
  decimals = MONEY_DECIMALS,
): string | null {
  const b = parseDecimal(v);
  return b ? fromBig(b, decimals) : null;
}

export const addDecimals = (a: string, b: string, d = MONEY_DECIMALS): string =>
  fromBig(toBig(a).plus(toBig(b)), d);
export const subDecimals = (a: string, b: string, d = MONEY_DECIMALS): string =>
  fromBig(toBig(a).minus(toBig(b)), d);
export const mulDecimals = (a: string, b: string, d = MONEY_DECIMALS): string =>
  fromBig(toBig(a).times(toBig(b)), d);
export const sumDecimals = (values: readonly string[], d = MONEY_DECIMALS): string =>
  fromBig(
    values.reduce((acc, v) => acc.plus(toBig(v)), new Big(0)),
    d,
  );

/** -1, 0, 1 */
export const compareDecimals = (a: string, b: string): -1 | 0 | 1 => toBig(a).cmp(toBig(b));
export const isZero = (v: string): boolean => toBig(v).eq(0);
