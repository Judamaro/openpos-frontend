// SPDX-License-Identifier: AGPL-3.0-or-later
import Big from 'big.js';
import { Sale, SaleLine } from '@shared/sales/sale.models';
import { combinedDiscount, discountBase } from './discount-math';

const line = (id: string, gross: string, own?: string, noDiscount = false) =>
  ({
    id,
    gross_amount: gross,
    no_discount: noDiscount,
    discount: own ? { type: 'AMOUNT', value: own, amount: own } : null,
  }) as SaleLine;
const sale = (lines: SaleLine[], percent?: string) =>
  ({
    lines,
    document_discount: percent ? { type: 'PERCENT', value: percent, amount: '0' } : null,
  }) as Sale;
const five = new Big(5);

describe('discount math', () => {
  it('a discount of the sale leaves out the products that admit none', () => {
    const s = sale([line('a', '10000', '500'), line('b', '4000', undefined, true)]);
    expect(discountBase(s, null).toString()).toBe('9500');
    expect(discountBase(s, s.lines[0]).toString()).toBe('10000');
  });

  it('adds the discount of the sale to the one of the line, as the limit of the role does', () => {
    const s = sale([line('a', '10000', '500'), line('b', '10000')]);
    expect(combinedDiscount(s, null, 'PERCENT', five, 0, 5)).toEqual({
      percent: 9.75,
      exceeds: true,
    });
    const doc = sale([line('a', '10000'), line('b', '10000')], '5');
    expect(combinedDiscount(doc, doc.lines[0], 'PERCENT', five, 0, 10)).toEqual({
      percent: 9.75,
      exceeds: false,
    });
  });

  it('says nothing when there is no other discount', () => {
    const s = sale([line('a', '10000')]);
    expect(combinedDiscount(s, null, 'PERCENT', five, 0, 5)).toBeNull();
    expect(combinedDiscount(s, s.lines[0], 'PERCENT', five, 0, 5)).toBeNull();
  });
});
