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

  it('never reports an entry that may be applied as not sent: it is checked instead', () => {
    const w = { id: 'a', label: '7701' };
    const e = normalizeCountEntries({
      pending: [{ id: 'b', label: '7702', sent: true }],
      unresolved: [w],
      notSent: [w, { id: 'b', label: '7702' }, { id: 'c', label: '7703' }],
    });
    expect(e.unresolved).toEqual([w, { id: 'b', label: '7702' }]);
    expect(e.notSent).toEqual([{ id: 'c', label: '7703' }]);
  });

  it('keeps the same label in both lists of an earlier version as two warnings', () => {
    sessionStorage.setItem(
      'openpos.inventory.count.k1',
      JSON.stringify({ pending: [], unresolved: ['7701'], notSent: ['7701'] }),
    );
    const e = loadCountEntries('k1')!;
    expect(e.unresolved.map((w) => w.label)).toEqual(['7701']);
    expect(e.notSent.map((w) => w.label)).toEqual(['7701']);
  });

  it('stores labels an earlier version reads, and takes its changes as the reference', () => {
    saveCountEntries('k1', {
      pending: [],
      unresolved: [{ id: 'a', label: '7701' }],
      notSent: [{ id: 'b', label: '7702' }],
    });
    const k = 'openpos.inventory.count.k1';
    const stored = JSON.parse(sessionStorage.getItem(k) ?? '{}');
    expect(stored.unresolved).toEqual(['7701']);
    expect(stored.notSent).toEqual(['7702']);
    expect(loadCountEntries('k1')?.unresolved).toEqual([{ id: 'a', label: '7701' }]);
    // A rolled-back version acknowledges 7702 and rewrites the key without the ids: that stays cleared.
    sessionStorage.setItem(k, JSON.stringify({ pending: [], unresolved: ['7701'], notSent: [] }));
    const e = loadCountEntries('k1')!;
    expect(e.unresolved.map((w) => w.label)).toEqual(['7701']);
    expect(e.notSent).toEqual([]);
    // It acknowledges everything and removes the key: nothing comes back.
    sessionStorage.removeItem(k);
    expect(loadCountEntries('k1')).toEqual({ pending: [], unresolved: [], notSent: [] });
  });

  it('ignores a malformed stored value', () => {
    sessionStorage.setItem('openpos.inventory.count.k1', '{"pending":[{"id":1}],"unresolved":"x"}');
    expect(loadCountEntries('k1')).toEqual({ pending: [], unresolved: [], notSent: [] });
  });
});
