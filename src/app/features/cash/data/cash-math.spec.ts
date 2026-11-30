// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  closeDifference,
  countTotal,
  differenceKind,
  normalizeCount,
  toBreakdownLines,
} from './cash-math';
import { reasonsFor } from './movement-reasons';

describe('cash math', () => {
  it('counts denominations without float error', () => {
    expect(countTotal({ '50000.0000': 2, '1000.0000': 3, '0.1000': 3 })).toBe('103000.3000');
    expect(countTotal({})).toBe('0.0000');
  });

  it('ignores negative, fractional and invalid counts', () => {
    expect(normalizeCount(-3)).toBe(0);
    expect(normalizeCount('2.9')).toBe(2);
    expect(normalizeCount('abc')).toBe(0);
    expect(countTotal({ '1000.0000': -1, '500.0000': 2.7 })).toBe('1000.0000');
  });

  it('builds breakdown lines only for counted denominations, values as money strings', () => {
    expect(toBreakdownLines({ '50000': 2, '20000': 0, '1000.0000': 1 })).toEqual([
      { value: '50000.0000', count: 2 },
      { value: '1000.0000', count: 1 },
    ]);
  });

  it('computes counted - expected and tolerance like the backend (|diff| > tolerance)', () => {
    expect(closeDifference('40000.0000', '35000.0000', '0.0000')).toEqual({
      difference: '-5000.0000',
      outOfTolerance: true,
    });
    expect(closeDifference('40000.0000', '40500.0000', '500.0000')).toEqual({
      difference: '500.0000',
      outOfTolerance: false,
    });
    expect(closeDifference('40000.0000', '40000.0000', '0.0000').outOfTolerance).toBe(false);
  });

  it('classifies the difference', () => {
    expect(differenceKind('0.0000')).toBe('exact');
    expect(differenceKind('10.0000')).toBe('surplus');
    expect(differenceKind('-10.0000')).toBe('shortage');
  });

  it('movement reasons follow the direction; OTHER needs a note', () => {
    expect(reasonsFor('OUT').map((r) => r.code)).toEqual([
      'VAULT_DROP',
      'SUPPLIER_PAYMENT',
      'PETTY_EXPENSE',
      'OTHER',
    ]);
    expect(reasonsFor('IN').map((r) => r.code)).toEqual(['FLOAT_IN', 'OTHER']);
    expect(reasonsFor('IN').find((r) => r.code === 'OTHER')?.requiresNote).toBe(true);
  });
});
