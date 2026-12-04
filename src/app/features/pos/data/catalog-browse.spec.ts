// SPDX-License-Identifier: AGPL-3.0-or-later
import { browseCatalog, categorySubtree } from './catalog-browse';
import { PosVariant } from './models';

const item = (sku: string, name: string, category: string | null): PosVariant =>
  ({ id: sku, sku, display_name: name, category_id: category }) as PosVariant;

const CATEGORIES = [
  { id: 'food', parent_id: null },
  { id: 'dairy', parent_id: 'food' },
  { id: 'cheese', parent_id: 'dairy' },
  { id: 'cleaning', parent_id: null },
];

describe('categorySubtree', () => {
  it('includes the category and every descendant', () => {
    expect([...categorySubtree(CATEGORIES, 'food')].sort()).toEqual(['cheese', 'dairy', 'food']);
    expect([...categorySubtree(CATEGORIES, 'cleaning')]).toEqual(['cleaning']);
  });
});

describe('browseCatalog', () => {
  const items = [
    item('S3', 'queso campesino', 'cheese'),
    item('S1', 'Agua 600 ml', null),
    item('S2', 'Leche entera', 'dairy'),
    item('S4', 'Detergente', 'cleaning'),
    item('S5', 'Ácido bórico', 'cleaning'),
  ];

  it('lists everything by name, ignoring case and accents', () => {
    expect(browseCatalog(items, null, CATEGORIES).map((v) => v.sku)).toEqual([
      'S5',
      'S1',
      'S4',
      'S2',
      'S3',
    ]);
  });

  it('keeps only the selected category subtree', () => {
    expect(browseCatalog(items, 'food', CATEGORIES).map((v) => v.sku)).toEqual(['S2', 'S3']);
    expect(browseCatalog(items, 'cheese', CATEGORIES).map((v) => v.sku)).toEqual(['S3']);
  });

  it('does not reorder the input array', () => {
    const copy = [...items];
    browseCatalog(items, null, CATEGORIES);
    expect(items).toEqual(copy);
  });
});
