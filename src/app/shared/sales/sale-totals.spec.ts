// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  grossTotal,
  lineAmount,
  receiptIncludesTax,
  receiptLineGross,
  taxLabel,
} from './sale-totals';

const rline = (
  unit_price: string,
  quantity: string,
  total: string,
  tax: string,
  discount: string,
) => ({ unit_price, quantity, total, tax_amount: tax, discount_amount: discount }) as never;

describe('sale totals as people read them', () => {
  // 10 000 with 20 % off: 8 000 to pay, 1 277 of it IVA at 19 %.
  const included = { subtotal: '6723.0000', discount_total: '2000.0000', total: '8000.0000' };
  // The same prices without IVA: 8 000 + 1 520.
  const added = { subtotal: '8000.0000', discount_total: '2000.0000', total: '9520.0000' };

  it('gross - discount is the total when prices include taxes, and the taxable base when they do not', () => {
    expect(grossTotal(included, true)).toBe('10000.0000');
    expect(grossTotal(added, false)).toBe('10000.0000');
  });

  it('without taxes it is the same either way', () => {
    const t = { subtotal: '135600.0000', discount_total: '33900.0000', total: '135600.0000' };
    expect(grossTotal(t, true)).toBe('169500.0000');
    expect(grossTotal(t, false)).toBe('169500.0000');
  });

  it('tells from a receipt whether its prices include taxes', () => {
    const lines = [rline('5000', '2.000', '0', '0', '0')];
    expect(receiptIncludesTax({ ...included, lines })).toBe(true);
    expect(receiptIncludesTax({ ...added, lines })).toBe(false);
  });

  it('is not misled by the rounding of weighed lines', () => {
    const lines = [rline('3333.0000', '0.333', '0', '0', '0')]; // 1109.889 -> 1110
    const t = { subtotal: '933.0000', discount_total: '0.0000', total: '1110.0000' };
    expect(receiptIncludesTax({ ...t, lines })).toBe(true);
  });

  it('the lines of a receipt before discounts add up to its gross', () => {
    expect(receiptLineGross(rline('5000', '2', '8000.0000', '1277.0000', '2000.0000'), true)).toBe(
      '10000.0000',
    );
    expect(receiptLineGross(rline('5000', '2', '9520.0000', '1520.0000', '2000.0000'), false)).toBe(
      '10000.0000',
    );
  });

  it('names a tax with its rate once', () => {
    expect(taxLabel('IVA 19%', '19.000000')).toBe('IVA 19%');
    expect(taxLabel('IVA', '19.000000')).toBe('IVA 19%');
    expect(taxLabel('INC', '2.500000')).toBe('INC 2.5%');
    expect(taxLabel('Bolsas', '66.000000', true)).toBe('Bolsas');
  });

  it('a line keeps its amount when the whole sale is discounted', () => {
    expect(lineAmount({ gross_amount: '7600.0000', discount: null })).toBe('7600.0000');
    expect(
      lineAmount({ gross_amount: '3800.0000', discount: { amount: '190.0000' } as never }),
    ).toBe('3610.0000');
  });
});
