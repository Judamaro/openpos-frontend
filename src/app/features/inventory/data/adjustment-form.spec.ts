// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  LineDraft,
  buildAdjustmentRequest,
  directionAllows,
  estimateTotal,
  forcedSign,
  hasIssues,
  lineDelta,
  noteMissing,
  validateAdjustment,
} from './adjustment-form';
import { AdjustmentReason } from './models';

const reason = (o: Partial<AdjustmentReason> = {}): AdjustmentReason => ({
  code: 'DAMAGE',
  name: 'Daño',
  direction: 'OUT',
  requires_note: false,
  is_active: true,
  ...o,
});
const line = (o: Partial<LineDraft> = {}): LineDraft => ({
  variantId: 'v1',
  sign: -1,
  quantity: '2',
  unitCost: null,
  ...o,
});

describe('adjustment form logic', () => {
  it('lineDelta signs and normalises to 3 decimals; rejects bad quantities', () => {
    expect(lineDelta({ sign: -1, quantity: '2' })).toBe('-2.000');
    expect(lineDelta({ sign: 1, quantity: '1,5' })).toBe('1.500');
    expect(lineDelta({ sign: 1, quantity: '0' })).toBeNull();
    expect(lineDelta({ sign: 1, quantity: '-1' })).toBeNull();
    expect(lineDelta({ sign: 1, quantity: '1.2345' })).toBeNull();
    expect(lineDelta({ sign: 1, quantity: '' })).toBeNull();
  });

  it('direction vs sign', () => {
    expect(directionAllows('OUT', '-1.000')).toBe(true);
    expect(directionAllows('OUT', '1.000')).toBe(false);
    expect(directionAllows('IN', '1.000')).toBe(true);
    expect(directionAllows('IN', '-1.000')).toBe(false);
    expect(directionAllows('BOTH', '-1.000')).toBe(true);
    expect(directionAllows('BOTH', '0')).toBe(false);
    expect(forcedSign('IN')).toBe(1);
    expect(forcedSign('OUT')).toBe(-1);
    expect(forcedSign('BOTH')).toBeNull();
  });

  it('note is needed (>= 10 chars) only when the reason requires it', () => {
    const other = reason({ code: 'OTHER', direction: 'BOTH', requires_note: true });
    expect(noteMissing(other, 'corto')).toBe(true);
    expect(noteMissing(other, '   123456789   ')).toBe(true);
    expect(noteMissing(other, '1234567890')).toBe(false);
    expect(noteMissing(reason(), '')).toBe(false);
  });

  it('flags a missing reason, missing lines and the note rule', () => {
    expect(validateAdjustment(undefined, '', [line()]).form).toContain('reason_required');
    expect(validateAdjustment(reason(), '', []).form).toContain('lines_required');
    const other = reason({ direction: 'BOTH', requires_note: true });
    expect(validateAdjustment(other, 'x', [line()]).form).toEqual(['note_required']);
    expect(hasIssues(validateAdjustment(reason(), '', [line()]))).toBe(false);
  });

  it('flags per-line problems: direction, quantity and duplicates', () => {
    const issues = validateAdjustment(reason({ direction: 'OUT' }), '', [
      line({ sign: 1 }),
      line({ variantId: 'v2', quantity: 'abc' }),
      line({ variantId: 'v1' }),
    ]);
    expect(issues.lines[0]).toEqual(['direction_mismatch']);
    expect(issues.lines[1]).toEqual(['quantity_invalid']);
    expect(issues.lines[2]).toEqual(['duplicate']);
  });

  it('estimates the value of priced entries and counts the unpriced lines', () => {
    const est = estimateTotal([
      line({ sign: 1, quantity: '10', unitCost: '1500.0000' }),
      line({ variantId: 'v2', sign: 1, quantity: '2.5', unitCost: '1000' }),
      line({ variantId: 'v3', sign: -1, quantity: '4', unitCost: '999' }),
      line({ variantId: 'v4', sign: 1, quantity: '1' }),
    ]);
    expect(est.total).toBe('17500.0000');
    expect(est.uncosted).toBe(2);
  });

  it('builds the request: signed deltas, cost only on entries, post flag, trimmed note', () => {
    const body = buildAdjustmentRequest({
      id: 'id1',
      branchId: 'b1',
      reasonCode: 'CORRECTION',
      note: '  hola  ',
      post: true,
      lines: [
        line({ sign: 1, quantity: '3', unitCost: '1200' }),
        line({ variantId: 'v2', sign: -1, quantity: '1', unitCost: '50' }),
      ],
    });
    expect(body).toEqual({
      id: 'id1',
      branch_id: 'b1',
      reason_code: 'CORRECTION',
      note: 'hola',
      post: true,
      lines: [
        { variant_id: 'v1', quantity_delta: '3.000', unit_cost: '1200.0000' },
        { variant_id: 'v2', quantity_delta: '-1.000', unit_cost: null },
      ],
    });
  });
});
