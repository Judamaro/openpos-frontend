// SPDX-License-Identifier: AGPL-3.0-or-later
const WEIGHTS = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];

/** DIAN check digit (dígito de verificación) of a NIT body of 1 to 15 digits. */
export function nitCheckDigit(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i++) sum += +body[body.length - 1 - i] * WEIGHTS[i];
  const r = sum % 11;
  return r < 2 ? r : 11 - r;
}

/**
 * Colombian NIT, mirroring the backend `ColombianNit.TryNormalize`: accepts `900123456-8`, `900.123.456-8`
 * or `9001234568` (last digit is the check digit); the body has 6 to 10 digits. Returns `900123456-8`, or null.
 */
export function normalizeNit(value: string | null | undefined): string | null {
  const text = (value ?? '').trim().replace(/[.\s]/g, '');
  if (!text) return null;
  const dash = text.indexOf('-');
  const body = dash >= 0 ? text.slice(0, dash) : text.slice(0, -1);
  const dv = dash >= 0 ? text.slice(dash + 1) : text.slice(-1);
  if (!/^\d{6,10}$/.test(body) || !/^\d$/.test(dv)) return null;
  return nitCheckDigit(body) === +dv ? `${body}-${dv}` : null;
}
