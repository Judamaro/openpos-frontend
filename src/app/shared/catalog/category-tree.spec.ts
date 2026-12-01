// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  CategoryLike,
  MAX_CATEGORY_DEPTH,
  buildCategoryTree,
  canAddChild,
  canMoveUnder,
  flattenCategoryTree,
  subtreeHeight,
  subtreeIds,
} from './category-tree';

const c = (id: string, parent_id: string | null, name: string, sort_order = 0): CategoryLike => ({
  id,
  parent_id,
  name,
  sort_order,
});

describe('category tree', () => {
  const flat = [
    c('c', 'a', 'Gaseosas', 2),
    c('b', null, 'Aseo', 2),
    c('a', null, 'Bebidas', 1),
    c('d', 'a', 'Aguas', 1),
    c('e', 'c', 'Light', 0),
  ];

  it('nests children, sorts by sort_order then name and computes depth/path', () => {
    const tree = buildCategoryTree(flat);
    expect(tree.map((n) => n.data.id)).toEqual(['a', 'b']);
    expect(tree[0].children.map((n) => n.data.id)).toEqual(['d', 'c']);
    const light = tree[0].children[1].children[0];
    expect(light.depth).toBe(3);
    expect(light.path).toBe('Bebidas > Gaseosas > Light');
  });

  it('treats orphans as roots and survives cycles', () => {
    const tree = buildCategoryTree([c('x', 'ghost', 'X'), c('y', 'z', 'Y'), c('z', 'y', 'Z')]);
    expect(tree.map((n) => n.data.id)).toEqual(['x']);
    expect(flattenCategoryTree(tree)).toHaveLength(1);
  });

  it('flattens depth-first', () => {
    expect(flattenCategoryTree(buildCategoryTree(flat)).map((n) => n.data.id)).toEqual([
      'a',
      'd',
      'c',
      'e',
      'b',
    ]);
  });

  it('collects the subtree ids', () => {
    expect([...subtreeIds(flat, 'a')].sort()).toEqual(['a', 'c', 'd', 'e']);
    expect([...subtreeIds(flat, 'b')]).toEqual(['b']);
  });

  it('limits depth when adding a child or moving', () => {
    const deep = [c('1', null, '1'), c('2', '1', '2'), c('3', '2', '3'), c('4', '3', '4')];
    const nodes = flattenCategoryTree(buildCategoryTree(deep));
    expect(canAddChild(nodes[2])).toBe(true);
    expect(canAddChild(nodes[MAX_CATEGORY_DEPTH - 1])).toBe(false);
    const tree = buildCategoryTree([...deep, c('s', null, 'S'), c('t', 's', 'T')]);
    const s = tree.find((n) => n.data.id === 's')!;
    expect(subtreeHeight(s)).toBe(2);
    const three = flattenCategoryTree(tree).find((n) => n.data.id === '3')!;
    expect(canMoveUnder(s, three)).toBe(false); // 3 + 2 > 4
    expect(canMoveUnder(s, null)).toBe(true);
  });
});
