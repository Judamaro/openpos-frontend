// SPDX-License-Identifier: AGPL-3.0-or-later
/** Common PINs not caught by the structural rules: same list as the backend `PinPolicy` (CFG-03 RN-2). */
const BLACKLIST = new Set([
  '2580',
  '0852',
  '1357',
  '2468',
  '1379',
  '1004',
  '2000',
  '2001',
  '1122',
  '6969',
  '4200',
  '1313',
  '1212',
  '2020',
  '2021',
  '2022',
  '2023',
  '2024',
  '2025',
  '2026',
  '1990',
  '1234',
  '4321',
  '1010',
  '0101',
  '7777',
  '5683',
  '0007',
  '1111',
  '9999',
  '8520',
  '12345',
  '54321',
  '13579',
  '24680',
  '11223',
  '12321',
  '11111',
  '00000',
  '99999',
  '98765',
  '112233',
  '123123',
  '121212',
  '123456',
  '654321',
  '000000',
  '111111',
  '999999',
  '123321',
  '159753',
  '147258',
  '258369',
  '010101',
  '696969',
  '112211',
  '102030',
  '135790',
  '654123',
  '789456',
  '456789',
  '987654',
  '321654',
  '123654',
  '159357',
  '202020',
  '101010',
  '111222',
]);

function isRun(pin: string, step: 1 | -1): boolean {
  for (let i = 1; i < pin.length; i++) {
    if (+pin[i] !== (+pin[i - 1] + step + 10) % 10) return false;
  }
  return true;
}

/**
 * True for guessable PINs, mirroring the backend `PinPolicy.IsTrivial`: blacklisted, one repeated digit,
 * a straight run (1234, 4321, 7890, 0987) or a repeated block (1212, 123123).
 */
export function isTrivialPin(pin: string): boolean {
  if (!/^\d{4,6}$/.test(pin)) return false;
  if (BLACKLIST.has(pin) || isRun(pin, 1) || isRun(pin, -1)) return true;
  for (let size = 1; size <= pin.length / 2; size++) {
    if (pin.length % size === 0 && [...pin].every((d, i) => d === pin[i % size])) return true;
  }
  return false;
}
