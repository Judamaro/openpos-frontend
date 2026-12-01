// SPDX-License-Identifier: AGPL-3.0-or-later
const COMMON = new Set([
  '1234',
  '4321',
  '0000',
  '1212',
  '2580',
  '1122',
  '2000',
  '1004',
  '123456',
  '654321',
  '000000',
  '111111',
]);

/** True for guessable PINs: all same digit, straight sequences, or very common ones (SEG-03 hint, non-blocking). */
export function isTrivialPin(pin: string): boolean {
  if (!/^\d{4,6}$/.test(pin)) return false;
  if (COMMON.has(pin)) return true;
  if (/^(\d)\1+$/.test(pin)) return true;
  const d = [...pin].map(Number);
  const step = d[1] - d[0];
  return (step === 1 || step === -1) && d.every((x, i) => i === 0 || x - d[i - 1] === step);
}
