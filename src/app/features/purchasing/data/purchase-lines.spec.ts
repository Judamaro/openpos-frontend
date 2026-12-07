// SPDX-License-Identifier: AGPL-3.0-or-later
import { PurchaseOrder } from './models';
import {
  LineDraft,
  costOf,
  estimateLines,
  lineIssues,
  linesChanged,
  mergeLineEdits,
  conflictingLines,
  tooManyLines,
  orderLineDrafts,
  quantityOf,
  toCreateOrder,
  toPurchaseLines,
  toReceiptLines,
  toUpdateOrder,
  trimDecimal,
} from './purchase-lines';

const draft = (o: Partial<LineDraft> = {}): LineDraft => ({
  variantId: 'v1',
  poLineId: null,
  sku: 'SKU-1',
  name: 'Item',
  quantity: '2',
  unitCost: '',
  ...o,
});

const order = (o: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  id: 'po1',
  number: 1,
  code: 'PO-000001',
  supplier_id: 's1',
  branch_id: 'b1',
  status: 'DRAFT',
  expected_at: '2026-12-20',
  note: 'Urgent',
  currency: 'COP',
  subtotal: '0.0000',
  approved_by: null,
  approved_at: null,
  closed_by: null,
  closed_at: null,
  cancelled_at: null,
  created_by: null,
  created_at: '2026-12-07T10:00:00Z',
  version: 1,
  lines: [],
  ...o,
});

describe('purchase lines', () => {
  it('normalises quantities and refuses zero unless allowed', () => {
    expect(quantityOf('2,5')).toBe('2.500');
    expect(quantityOf('0')).toBeNull();
    expect(quantityOf('0', true)).toBe('0.000');
    expect(quantityOf('-1', true)).toBeNull();
    expect(quantityOf('1.2345')).toBeNull();
    expect(quantityOf('abc')).toBeNull();
  });

  it('tells an empty cost (proposed) from an invalid one', () => {
    expect(costOf('')).toBeUndefined();
    expect(costOf('  ')).toBeUndefined();
    expect(costOf('1500')).toBe('1500.0000');
    expect(costOf('0')).toBe('0.0000');
    expect(costOf('-1')).toBeNull();
    expect(costOf('1.23456')).toBeNull();
  });

  it('reports issues per line', () => {
    const issues = lineIssues([draft(), draft({ quantity: '0', unitCost: 'x' })]);
    expect(issues).toEqual({ 1: ['quantity_invalid', 'cost_invalid'] });
    expect(lineIssues([draft({ quantity: '0' })], true)).toEqual({});
  });

  it('estimates only the costed lines and counts the proposed ones', () => {
    const e = estimateLines([
      draft({ quantity: '2', unitCost: '1000' }),
      draft({ variantId: 'v2', quantity: '1' }),
      draft({ variantId: 'v3', quantity: 'x', unitCost: '5' }),
    ]);
    expect(e).toEqual({ total: '2000.0000', uncosted: 1 });
  });

  it('builds order lines leaving an empty cost out', () => {
    expect(toPurchaseLines([draft({ unitCost: '10' }), draft({ variantId: 'v2' })])).toEqual([
      { variant_id: 'v1', quantity_ordered: '2.000', unit_cost: '10.0000' },
      { variant_id: 'v2', quantity_ordered: '2.000' },
    ]);
  });

  it('builds receipt lines by order line or by variant', () => {
    expect(
      toReceiptLines([
        draft({ poLineId: 'l1', quantity: '0' }),
        draft({ variantId: 'v9', unitCost: '3' }),
      ]),
    ).toEqual([
      { po_line_id: 'l1', quantity: '0.000' },
      { variant_id: 'v9', quantity: '2.000', unit_cost: '3.0000' },
    ]);
  });

  it('detects changed lines ignoring formatting', () => {
    const base = [draft({ quantity: '2', unitCost: '10' })];
    expect(linesChanged([draft({ quantity: '2.0', unitCost: '10,00' })], base)).toBe(false);
    expect(linesChanged([draft({ quantity: '3', unitCost: '10' })], base)).toBe(true);
    expect(linesChanged([], base)).toBe(true);
  });

  it('reads order lines as drafts with trimmed decimals', () => {
    const [d] = orderLineDrafts([
      {
        id: 'l1',
        line_no: 1,
        variant_id: 'v1',
        sku: 'A',
        display_name: 'A',
        quantity_ordered: '12.500',
        unit_cost: '3000.0000',
        quantity_received: '0.000',
        quantity_pending: '12.500',
      },
    ]);
    expect(d.quantity).toBe('12.5');
    expect(d.unitCost).toBe('3000');
    expect(trimDecimal('10')).toBe('10');
  });

  it('creates an order with only the filled header fields', () => {
    expect(
      toCreateOrder({ supplierId: 's1', branchId: null, expectedAt: '', note: '  ' }, [draft()]),
    ).toEqual({ supplier_id: 's1', lines: [{ variant_id: 'v1', quantity_ordered: '2.000' }] });
  });

  it('patches only what changed and clears an emptied note', () => {
    const o = order();
    expect(
      toUpdateOrder(
        { supplierId: 's1', branchId: 'b1', expectedAt: '2026-12-20', note: 'Urgent' },
        o,
      ),
    ).toBeNull();
    expect(
      toUpdateOrder({ supplierId: 's2', branchId: 'b1', expectedAt: '2026-12-21', note: '' }, o),
    ).toEqual({ supplier_id: 's2', expected_at: '2026-12-21', note: '' });
  });

  it('merges the user line edits over a newer revision, keeping changes to untouched lines', () => {
    const baseline = [
      draft({ variantId: 'a' }),
      draft({ variantId: 'b' }),
      draft({ variantId: 'c' }),
    ];
    const typed = [
      draft({ variantId: 'a', quantity: '7' }),
      draft({ variantId: 'b' }),
      draft({ variantId: 'd' }),
    ];
    const server = [
      draft({ variantId: 'a' }),
      draft({ variantId: 'b', quantity: '9' }),
      draft({ variantId: 'c' }),
    ];
    expect(mergeLineEdits(server, typed, baseline).map((l) => [l.variantId, l.quantity])).toEqual([
      ['a', '7'],
      ['b', '9'],
      ['d', '2'],
    ]);
  });

  it('names the lines both sides changed differently', () => {
    const baseline = [draft({ variantId: 'a', sku: 'A' }), draft({ variantId: 'b', sku: 'B' })];
    const typed = [
      draft({ variantId: 'a', sku: 'A', quantity: '7' }),
      draft({ variantId: 'b', sku: 'B', quantity: '3' }),
    ];
    const server = [
      draft({ variantId: 'a', sku: 'A', unitCost: '5' }),
      draft({ variantId: 'b', sku: 'B', quantity: '3' }),
    ];
    expect(conflictingLines(server, typed, baseline)).toEqual(['A']);
  });

  it('flags more than 500 lines', () => {
    expect(tooManyLines(Array.from({ length: 500 }, () => draft()))).toBe(false);
    expect(tooManyLines(Array.from({ length: 501 }, () => draft()))).toBe(true);
  });
});
