// SPDX-License-Identifier: AGPL-3.0-or-later
import { SaleLine } from '@shared/sales/sale.models';
import {
  SplitGrid,
  equalSplit,
  splitIssues,
  splitTotals,
  toSplitRequest,
  wholeLineSplit,
} from './split-math';

const line = (id: string, quantity: string, sellBy: 'UNIT' | 'WEIGHT' = 'UNIT', mod = false) =>
  ({ id, quantity, sell_by: sellBy, is_modifier: mod }) as SaleLine;

describe('split math', () => {
  it('splits units evenly with the leftover on the first parts', () => {
    const g = equalSplit([line('a', '5.000')], 2);
    expect(g).toEqual([{ a: '3' }, { a: '2' }]);
  });

  it('rotates the leftover units over the parts from one line to the next', () => {
    const g = equalSplit([line('a', '1.000'), line('b', '1.000'), line('c', '3.000')], 2);
    expect(g).toEqual([
      { a: '1', c: '2' },
      { b: '1', c: '1' },
    ]);
  });

  it('splits weights to 3 decimals with the residue on the last part', () => {
    const g = equalSplit([line('w', '1.000', 'WEIGHT')], 3);
    expect(g).toEqual([{ w: '0.333' }, { w: '0.333' }, { w: '0.334' }]);
  });

  it('gives the total of each part, with the extras of its lines', () => {
    const lines = [
      { ...line('a', '3.000'), total: '30000.0000' },
      { ...line('m', '3.000', 'UNIT', true), parent_line_id: 'a', total: '3000.0000' },
      { ...line('w', '1.000', 'WEIGHT'), total: '3200.0000' },
    ];
    const grid: SplitGrid = [{ a: '2', w: '0.5' }, { a: '1', w: '0,5' }, { a: 'x' }];
    expect(splitTotals(lines, grid, 0).map(Number)).toEqual([23600, 12600, 0]);
  });

  it('ignores modifier sub-lines', () => {
    expect(equalSplit([line('a', '2.000'), line('m', '2.000', 'UNIT', true)], 2)).toEqual([
      { a: '1' },
      { a: '1' },
    ]);
  });

  it('puts whole lines in the chosen parts', () => {
    const g = wholeLineSplit([line('a', '2.000'), line('b', '1.000')], 2, { b: 1 });
    expect(g).toEqual([{ a: '2' }, { b: '1' }]);
  });

  it('reports mismatches, fractional units and empty parts', () => {
    const lines = [line('a', '3.000'), line('b', '1.000')];
    const issues = splitIssues(lines, [{ a: '1.5', b: '1' }, { a: '1' }, {}]);
    expect(issues).toEqual([
      { kind: 'line', lineId: 'a', code: 'whole', assigned: '1.000' },
      { kind: 'part', part: 2, code: 'empty' },
    ]);
    expect(splitIssues(lines, [{ a: '2', b: '1' }, { a: '0' }])).toEqual([
      { kind: 'line', lineId: 'a', code: 'mismatch', assigned: '2.000' },
      { kind: 'part', part: 1, code: 'empty' },
    ]);
  });

  it('builds the request without zero quantities', () => {
    const lines = [line('a', '2.000'), line('b', '1.000')];
    expect(
      toSplitRequest(lines, [
        { a: '1', b: '0' },
        { a: '1', b: '1' },
      ]),
    ).toEqual({
      parts: [
        { lines: [{ line_id: 'a', quantity: '1.000' }] },
        {
          lines: [
            { line_id: 'a', quantity: '1.000' },
            { line_id: 'b', quantity: '1.000' },
          ],
        },
      ],
    });
  });
});
