// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadCountEntries, recoverCountEntries, saveCountEntries } from './count-entries';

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

  it('ignores a malformed stored value', () => {
    sessionStorage.setItem('openpos.inventory.count.k1', '{"pending":[{"id":1}],"unresolved":"x"}');
    expect(loadCountEntries('k1')).toEqual({ pending: [], unresolved: [], notSent: [] });
  });
});
