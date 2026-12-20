// SPDX-License-Identifier: AGPL-3.0-or-later
import Big from 'big.js';
import { DiscountKind, Sale, SaleLine } from '@shared/sales/sale.models';
import { lineAmount } from '@shared/sales/sale-totals';
import { toBig } from '@shared/util/decimal';

type SaleDiscounts = Pick<Sale, 'lines' | 'document_discount'>;

const ZERO = new Big(0);

/** What a discount applies to: the line before it, or the products of the sale that admit one, after their own. */
export function discountBase(sale: SaleDiscounts, line: SaleLine | null): Big {
  if (line) return toBig(line.gross_amount);
  return sale.lines
    .filter((l) => !l.no_discount)
    .reduce((sum, l) => sum.plus(toBig(lineAmount(l))), ZERO);
}

/** The amount of a discount over its base. */
export function discountAmount(base: Big, kind: DiscountKind, value: Big, minorUnits: number): Big {
  return kind === 'PERCENT' ? base.times(value).div(100).round(minorUnits, Big.roundHalfUp) : value;
}

export interface CombinedDiscount {
  /** Of the product that ends up with the largest one, with up to 2 decimals. */
  percent: number;
  /** Above the limit of the role, with the same rounding allowance as the backend (`DiscountLimits.Exceeds`). */
  exceeds: boolean;
}

/**
 * The limit of a role is for what the discounts of a line and of the sale add up to on each product (POS-03 RN-4), so
 * 5 % can need a supervisor with a limit of 5 %. Null when there is no other discount to add to.
 */
export function combinedDiscount(
  sale: SaleDiscounts,
  line: SaleLine | null,
  kind: DiscountKind,
  value: Big,
  minorUnits: number,
  limit: number | null,
): CombinedDiscount | null {
  const doc = line
    ? sale.document_discount && {
        kind: sale.document_discount.type,
        value: toBig(sale.document_discount.value),
      }
    : { kind, value };
  if (!doc || (!line && !sale.lines.some((l) => l.discount))) return null;

  const rows = sale.lines
    .filter((l) => !l.no_discount)
    .map((l) => {
      const gross = toBig(l.gross_amount);
      const own =
        line && l.id === line.id
          ? discountAmount(gross, kind, value, minorUnits)
          : toBig(l.discount?.amount);
      return { id: l.id, gross, own, net: gross.minus(own) };
    });
  const base = rows.reduce((sum, r) => sum.plus(r.net), ZERO);
  if (base.lte(0)) return null;
  const total = discountAmount(base, doc.kind, doc.value, minorUnits);

  let worst = ZERO;
  let exceeds = false;
  for (const r of rows) {
    if (r.gross.lte(0) || (line && r.id !== line.id)) continue;
    const discount = r.own.plus(total.times(r.net).div(base).round(minorUnits, Big.roundHalfUp));
    const percent = discount.div(r.gross).times(100);
    if (percent.gt(worst)) worst = percent;
    if (limit !== null) {
      const allowed = discountAmount(r.gross, 'PERCENT', new Big(limit), minorUnits).plus(
        new Big(10).pow(-minorUnits),
      );
      if (discount.gt(allowed)) exceeds = true;
    }
  }
  return { percent: Number(worst.toFixed(2)), exceeds };
}
