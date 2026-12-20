// SPDX-License-Identifier: AGPL-3.0-or-later
import { addDecimals, fromBig, toBig } from '@shared/util/decimal';
import { ReceiptDocument, ReceiptLine, Sale, SaleLine } from './sale.models';

/** `IVA 19%`: the name of a tax with its rate (already a percentage in the API), unless the name says it. */
export function taxLabel(name: string, rate: string, fixed = false): string {
  return fixed || name.includes('%') ? name : `${name} ${Number(toBig(rate).toFixed(2))}%`;
}

type Totals = Pick<Sale, 'subtotal' | 'discount_total' | 'total'>;

/**
 * What the products cost before any discount: the figure people subtract the discount from. The API's `subtotal` is
 * another one, the taxable base (after discounts and without taxes), and `subtotal - discount` is nobody's total.
 *
 * - Prices that include taxes: `gross - discount = total`; the taxes are inside, they are not added.
 * - Prices without taxes: `gross - discount + taxes = total`.
 */
export function grossTotal(t: Totals, pricesIncludeTax: boolean): string {
  return addDecimals(pricesIncludeTax ? t.total : t.subtotal, t.discount_total);
}

/**
 * Whether the prices of a receipt include taxes, which the document does not say: the products add up to the total or
 * to the taxable base, whichever is closer (each line is rounded on its own).
 */
export function receiptIncludesTax(
  r: Pick<ReceiptDocument, 'lines' | 'subtotal' | 'discount_total' | 'total'>,
): boolean {
  const gross = r.lines.reduce(
    (sum, l) => sum.plus(toBig(l.unit_price).times(toBig(l.quantity))),
    toBig('0'),
  );
  const paid = gross.minus(toBig(r.discount_total));
  return paid
    .minus(toBig(r.total))
    .abs()
    .lte(paid.minus(toBig(r.subtotal)).abs());
}

/** A line before its discounts, on the same footing as `grossTotal`: the lines add up to it. */
export function receiptLineGross(
  l: Pick<ReceiptLine, 'total' | 'tax_amount' | 'discount_amount'>,
  pricesIncludeTax: boolean,
): string {
  const paid = pricesIncludeTax ? toBig(l.total) : toBig(l.total).minus(toBig(l.tax_amount));
  return fromBig(paid.plus(toBig(l.discount_amount)));
}

/** A line with its own discount only: the discount of the whole sale is shown once, in the totals. */
export function lineAmount(l: Pick<SaleLine, 'gross_amount' | 'discount'>): string {
  return fromBig(toBig(l.gross_amount).minus(toBig(l.discount?.amount)));
}
