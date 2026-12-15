// SPDX-License-Identifier: AGPL-3.0-or-later
import { groupModifierLines } from './modifier-lines';
import { SaleLine } from './sale.models';

const line = (id: string, parent: string | null = null) =>
  ({ id, is_modifier: !!parent, parent_line_id: parent }) as SaleLine;

describe('groupModifierLines', () => {
  it('puts every sub-line under its parent, in line order', () => {
    const g = groupModifierLines([line('a'), line('m1', 'a'), line('b'), line('m2', 'a')]);
    expect(g.parents.map((l) => l.id)).toEqual(['a', 'b']);
    expect(g.modifiers.get('a')?.map((l) => l.id)).toEqual(['m1', 'm2']);
    expect(g.modifiers.has('b')).toBe(false);
  });

  it('shows an orphan sub-line as a line of its own', () => {
    expect(groupModifierLines([line('m', 'x')]).parents.map((l) => l.id)).toEqual(['m']);
  });
});
