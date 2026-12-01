// SPDX-License-Identifier: AGPL-3.0-or-later
import { stepQuantity } from './cart.component';
import { quantityProblem } from './line-edit-dialog.component';

describe('cart quantity helpers', () => {
  it('+/- step whole units for UNIT and 0.1 for WEIGHT, as 3-decimal strings', () => {
    expect(stepQuantity({ quantity: '2.000', sell_by: 'UNIT' }, 1)).toBe('3.000');
    expect(stepQuantity({ quantity: '1.000', sell_by: 'UNIT' }, -1)).toBe('0.000');
    expect(stepQuantity({ quantity: '0.350', sell_by: 'WEIGHT' }, 1)).toBe('0.450');
  });

  it('UNIT quantities must be whole; WEIGHT allows 3 decimals; max 99999', () => {
    expect(quantityProblem('2', 'UNIT')).toBeNull();
    expect(quantityProblem('2.5', 'UNIT')).toBe('integer');
    expect(quantityProblem('0.355', 'WEIGHT')).toBeNull();
    expect(quantityProblem('0.3555', 'WEIGHT')).toBe('invalid');
    expect(quantityProblem('0', 'UNIT')).toBe('invalid');
    expect(quantityProblem('100000', 'UNIT')).toBe('invalid');
    expect(quantityProblem('abc', 'UNIT')).toBe('invalid');
    expect(quantityProblem('1,5', 'WEIGHT')).toBeNull();
  });
});
