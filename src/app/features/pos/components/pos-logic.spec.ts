// SPDX-License-Identifier: AGPL-3.0-or-later
import { Sale } from '@shared/sales/sale.models';
import { stepQuantity } from './cart.component';
import { previewRequest } from './checkout-dialog.component';
import { quantityProblem } from './line-edit-dialog.component';

describe('cart quantity helpers', () => {
  it('+/- step whole units as 3-decimal strings, and never change a measured weight', () => {
    expect(stepQuantity({ quantity: '2.000', sell_by: 'UNIT' }, 1)).toBe('3.000');
    expect(stepQuantity({ quantity: '1.000', sell_by: 'UNIT' }, -1)).toBe('0.000');
    expect(stepQuantity({ quantity: '0.735', sell_by: 'WEIGHT' }, -1)).toBeNull();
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

describe('checkout preview request', () => {
  it('sends modifier sub-lines as the modifiers of their parent line (CAT-05)', () => {
    const sale = {
      document_discount: null,
      lines: [
        {
          id: 'a',
          variant_id: 'v1',
          unit_price: '10000.0000',
          quantity: '2.000',
          no_discount: false,
          discount: null,
        },
        {
          id: 'm1',
          variant_id: 'v1',
          unit_price: '2000.0000',
          quantity: '2.000',
          no_discount: false,
          discount: null,
          is_modifier: true,
          parent_line_id: 'a',
          modifier_option_id: 'o1',
        },
        {
          id: 'b',
          variant_id: 'v2',
          unit_price: '500.0000',
          quantity: '1.000',
          no_discount: true,
          discount: null,
        },
      ],
    } as unknown as Sale;
    expect(previewRequest(sale).lines).toEqual([
      {
        variant_id: 'v1',
        unit_price: '10000.0000',
        quantity: '2.000',
        no_discount: false,
        modifiers: ['o1'],
      },
      { variant_id: 'v2', unit_price: '500.0000', quantity: '1.000', no_discount: true },
    ]);
  });
});
