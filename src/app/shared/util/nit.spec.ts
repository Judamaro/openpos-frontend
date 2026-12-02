// SPDX-License-Identifier: AGPL-3.0-or-later
import { nitCheckDigit, normalizeNit } from './nit';

describe('normalizeNit', () => {
  it('computes the DIAN check digit', () => {
    expect(nitCheckDigit('900123456')).toBe(8);
    expect(nitCheckDigit('800197268')).toBe(4);
  });
  it.each([
    ['900123456-8', '900123456-8'],
    ['900.123.456-8', '900123456-8'],
    ['9001234568', '900123456-8'],
    [' 123456-3 ', '123456-3'],
  ])('accepts %s', (input, out) => expect(normalizeNit(input)).toBe(out));
  it.each(['', '1234', '900123456-7', '12345-6', '12345678901-2', '90012345a-8', '900123456-'])(
    'rejects %s',
    (input) => expect(normalizeNit(input)).toBeNull(),
  );
});
