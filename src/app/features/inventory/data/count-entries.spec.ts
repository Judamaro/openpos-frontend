// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  loadCountEntries,
  normalizeCountEntries,
  recoverCountEntries,
  saveCountEntries,
} from './count-entries';

describe('count entries', () => {
  beforeEach(() => sessionStorage.clear());

  it('keeps the entries of a count per tab and forgets them when empty', () => {
    saveCountEntries('k1', { pending: [], unresolved: [{ id: 'a', label: '7701' }], notSent: [] });
    expect(loadCountEntries('k1')?.unresolved).toEqual([{ id: 'a', label: '7701' }]);
    expect(loadCountEntries('k2')?.unresolved).toEqual([]);
    saveCountEntries('k1', { pending: [], unresolved: [], notSent: [] });
    expect(sessionStorage.length).toBe(0);
  });

  it('recovers sent entries as unresolved and queued ones as not sent', () => {
    const r = recoverCountEntries({
      pending: [
        { id: 'a', label: '7701', sent: true },
        { id: 'b', label: '7702', sent: false },
      ],
      unresolved: [{ id: 'z', label: '7701' }],
      notSent: [],
    });
    expect(r).toEqual({
      pending: [],
      unresolved: [
        { id: 'z', label: '7701' },
        { id: 'a', label: '7701' },
      ],
      notSent: [{ id: 'b', label: '7702' }],
    });
  });

  it('reads labels stored by an earlier version as warnings of their own', () => {
    sessionStorage.setItem('openpos.inventory.count.k1', '{"pending":[],"unresolved":["7701"]}');
    expect(loadCountEntries('k1')?.unresolved.map((w) => w.label)).toEqual(['7701']);
  });

  it('never reports an entry that may be applied as not sent', () => {
    const w = { id: 'a', label: '7701' };
    expect(
      normalizeCountEntries({
        pending: [{ id: 'b', label: '7702', sent: true }],
        unresolved: [w],
        notSent: [w, { id: 'b', label: '7702' }, { id: 'c', label: '7703' }],
      }).notSent,
    ).toEqual([{ id: 'c', label: '7703' }]);
  });

  it('keeps a labels-only copy for an earlier version and reads back what it wrote there', () => {
    saveCountEntries('k1', { pending: [], unresolved: [{ id: 'a', label: '7701' }], notSent: [] });
    const legacy = JSON.parse(sessionStorage.getItem('openpos.inventory.count.k1') ?? '{}');
    expect(legacy.unresolved).toEqual(['7701']);
    // A rolled-back version adds a warning there; moving forward again keeps both.
    sessionStorage.setItem(
      'openpos.inventory.count.k1',
      JSON.stringify({ ...legacy, notSent: ['7702'] }),
    );
    const e = loadCountEntries('k1')!;
    expect(e.unresolved).toEqual([{ id: 'a', label: '7701' }]);
    expect(e.notSent.map((w) => w.label)).toEqual(['7702']);
  });

  it('ignores a malformed stored value', () => {
    sessionStorage.setItem('openpos.inventory.count.k1', '{"pending":[{"id":1}],"unresolved":"x"}');
    expect(loadCountEntries('k1')).toEqual({ pending: [], unresolved: [], notSent: [] });
  });
});
