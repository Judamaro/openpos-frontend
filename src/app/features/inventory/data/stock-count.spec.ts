// SPDX-License-Identifier: AGPL-3.0-or-later
import { StockCountLine } from './models';
import { countQuantity, isBlind, mergeCountLines } from './stock-count';

const line = (id: string, counted: string | null = null): StockCountLine => ({
  id,
  line_no: 1,
  variant_id: 'v-' + id,
  sku: id,
  display_name: id,
  expected_quantity: null,
  counted_quantity: counted,
  counted_at: null,
  counted_by: null,
  difference: null,
  unit_cost_at_post: null,
  movement_id: null,
});

describe('stock count helpers', () => {
  it('countQuantity accepts 0 or more with up to 3 decimals', () => {
    expect(countQuantity('2')).toBe('2.000');
    expect(countQuantity(' 1,5 ')).toBe('1.500');
    expect(countQuantity('0')).toBe('0.000');
    expect(countQuantity('0.125')).toBe('0.125');
    expect(countQuantity('0.1255')).toBeNull();
    expect(countQuantity('-1')).toBeNull();
    expect(countQuantity('abc')).toBeNull();
    expect(countQuantity('')).toBeNull();
  });

  it('isBlind only while OPEN for callers that cannot approve', () => {
    expect(isBlind({ status: 'OPEN' }, false)).toBe(true);
    expect(isBlind({ status: 'OPEN' }, true)).toBe(false);
    expect(isBlind({ status: 'SUBMITTED' }, false)).toBe(false);
  });

  it('mergeCountLines replaces known lines and appends new ones only when all pages are loaded', () => {
    const loaded = [line('a'), line('b')];
    const updated = [line('b', '3.000'), line('c', '1.000')];
    expect(mergeCountLines(loaded, updated, false).map((l) => [l.id, l.counted_quantity])).toEqual([
      ['a', null],
      ['b', '3.000'],
    ]);
    expect(mergeCountLines(loaded, updated, true).map((l) => l.id)).toEqual(['a', 'b', 'c']);
  });
});
