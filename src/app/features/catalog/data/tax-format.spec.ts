// SPDX-License-Identifier: AGPL-3.0-or-later
import { formatRate, moveItem, toRateString, trimRate } from './tax-format';

describe('tax format', () => {
  it('trims and formats rates', () => {
    expect(trimRate('19.000000')).toBe('19');
    expect(trimRate('8.500000')).toBe('8.5');
    expect(trimRate('0.000000')).toBe('0');
    expect(formatRate('19.000000', 'PERCENT')).toBe('19 %');
    expect(formatRate('150.000000', 'FIXED_PER_UNIT')).toBe('150');
  });

  it('normalizes input to 6 decimals', () => {
    expect(toRateString('19')).toBe('19.000000');
    expect(toRateString('8,5')).toBe('8.500000');
    expect(toRateString('1.1234567')).toBe('1.123456');
    expect(toRateString('abc')).toBeNull();
    expect(toRateString('')).toBeNull();
  });

  it('reorders items without mutating or going out of bounds', () => {
    const l = ['a', 'b', 'c'];
    expect(moveItem(l, 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(l, 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(l, 0, -1)).toEqual(['a', 'b', 'c']);
    expect(l).toEqual(['a', 'b', 'c']);
  });
});
