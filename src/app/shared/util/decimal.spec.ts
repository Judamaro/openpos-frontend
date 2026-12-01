// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  addDecimals,
  compareDecimals,
  fromBig,
  mulDecimals,
  parseDecimal,
  subDecimals,
  sumDecimals,
  toBig,
  toFixedDecimal,
} from './decimal';

describe('decimal helpers', () => {
  it('parses dot and comma, rejects garbage', () => {
    expect(parseDecimal('12,5')?.toString()).toBe('12.5');
    expect(parseDecimal(' 7 ')?.toString()).toBe('7');
    expect(parseDecimal('1e3')).toBeNull();
    expect(parseDecimal('')).toBeNull();
    expect(parseDecimal(null)).toBeNull();
  });

  it('normalises to fixed decimals', () => {
    expect(toFixedDecimal('11900')).toBe('11900.0000');
    expect(toFixedDecimal('1,5', 3)).toBe('1.500');
    expect(toFixedDecimal('x')).toBeNull();
    expect(fromBig(toBig('2.00005'), 4)).toBe('2.0001');
  });

  it('does exact arithmetic (no float drift)', () => {
    expect(addDecimals('0.1000', '0.2000')).toBe('0.3000');
    expect(subDecimals('1.0000', '0.9000')).toBe('0.1000');
    expect(mulDecimals('3.000', '19.99')).toBe('59.9700');
    expect(sumDecimals(['0.1', '0.2', '0.3'])).toBe('0.6000');
  });

  it('compares', () => {
    expect(compareDecimals('10.0000', '9.9999')).toBe(1);
    expect(compareDecimals('1.50', '1.5000')).toBe(0);
    expect(compareDecimals('-1', '0')).toBe(-1);
  });
});
