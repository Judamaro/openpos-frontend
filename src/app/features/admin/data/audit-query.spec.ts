// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  EMPTY_AUDIT_FILTERS,
  auditRange,
  buildAuditParams,
  diffEntry,
  hasAuditRangeError,
} from './audit-query';

const TZ = 'America/Bogota';

describe('audit filters -> query', () => {
  it('an empty filter sends nothing', () => {
    const p = buildAuditParams(EMPTY_AUDIT_FILTERS, TZ);
    expect(Object.values(p).filter((v) => v !== undefined)).toEqual([]);
  });

  it('uses the backend parameter names and trims text', () => {
    const p = buildAuditParams(
      {
        actorId: 'u1',
        action: ' sale.voided ',
        entityType: 'sale',
        entityId: ' s1 ',
        from: null,
        to: null,
      },
      TZ,
      { format: 'csv' },
    );
    expect(p).toMatchObject({
      actor_id: 'u1',
      action: 'sale.voided',
      entity_type: 'sale',
      entity_id: 's1',
      format: 'csv',
    });
  });

  it('turns business-timezone days into an inclusive instant range', () => {
    const r = auditRange({ from: '2026-12-01', to: '2026-12-02' }, TZ);
    expect(r.from).toBe('2026-12-01T05:00:00.000Z');
    expect(r.to).toBe('2026-12-03T04:59:59.999Z');
  });

  it('omits a missing bound', () => {
    expect(auditRange({ from: null, to: null }, TZ)).toEqual({});
    expect(auditRange({ from: '2026-12-01', to: null }, TZ).to).toBeUndefined();
  });

  it('detects an inverted range', () => {
    expect(hasAuditRangeError({ from: '2026-12-05', to: '2026-12-01' })).toBe(true);
    expect(hasAuditRangeError({ from: '2026-12-01', to: '2026-12-01' })).toBe(false);
    expect(hasAuditRangeError({ from: null, to: '2026-12-01' })).toBe(false);
  });
});

describe('audit diff', () => {
  it('lists added, removed and changed top-level keys only', () => {
    const rows = diffEntry({ a: 1, b: 2, c: 3 }, { a: 1, b: 5, d: 4 });
    expect(rows.map((r) => [r.key, r.kind])).toEqual([
      ['b', 'changed'],
      ['c', 'removed'],
      ['d', 'added'],
    ]);
  });

  it('handles null before/after (create/delete)', () => {
    expect(diffEntry(null, { x: 1 })).toEqual([
      { key: 'x', before: undefined, after: 1, kind: 'added' },
    ]);
    expect(diffEntry({ x: 1 }, null)[0].kind).toBe('removed');
    expect(diffEntry(null, null)).toEqual([]);
  });

  it('compares nested values structurally', () => {
    expect(diffEntry({ n: { a: [1, 2] } }, { n: { a: [1, 2] } })).toEqual([]);
  });
});
