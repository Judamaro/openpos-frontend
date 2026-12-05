// SPDX-License-Identifier: AGPL-3.0-or-later
import { ProductOption, Variant } from './models';
import {
  missingCombinations,
  sortVariants,
  toOptionDrafts,
  toSetOptionsRequest,
  validateOptionDrafts,
  variantLabel,
} from './variant-options';

const options: ProductOption[] = [
  {
    id: 'color',
    name: 'Color',
    position: 1,
    values: [
      { id: 'red', value: 'Rojo', sort_order: 0 },
      { id: 'blue', value: 'Azul', sort_order: 1 },
    ],
  },
  {
    id: 'size',
    name: 'Talla',
    position: 0,
    values: [
      { id: 's', value: 'S', sort_order: 1 },
      { id: 'm', value: 'M', sort_order: 0 },
    ],
  },
];

const variant = (
  id: string,
  values: [string, string, string, string][],
  extra: Partial<Variant> = {},
): Variant => ({
  id,
  sku: `SKU-${id}`,
  name_suffix: null,
  price: '10.00',
  cost: '5.00',
  is_default: false,
  low_stock_threshold: null,
  status: 'ACTIVE',
  barcodes: [],
  option_values: values.map(([option_id, option, value_id, value]) => ({
    option_id,
    option,
    value_id,
    value,
  })),
  version: 1,
  ...extra,
});

describe('variant options', () => {
  it('orders drafts by position and values by sort order, keeping ids', () => {
    expect(toOptionDrafts(options)).toEqual([
      {
        id: 'size',
        name: 'Talla',
        values: [
          { id: 'm', value: 'M' },
          { id: 's', value: 'S' },
        ],
      },
      {
        id: 'color',
        name: 'Color',
        values: [
          { id: 'red', value: 'Rojo' },
          { id: 'blue', value: 'Azul' },
        ],
      },
    ]);
  });

  it('trims the request, drops blank values and omits missing ids', () => {
    expect(
      toSetOptionsRequest([
        { name: ' Talla ', values: [{ value: ' M ' }, { value: '  ' }, { id: 'x', value: 'L' }] },
      ]),
    ).toEqual({ options: [{ name: 'Talla', values: [{ value: 'M' }, { id: 'x', value: 'L' }] }] });
  });

  it('validates the drafts like the backend', () => {
    const ok = { name: 'Talla', values: [{ value: 'M' }] };
    expect(validateOptionDrafts([ok])).toBeNull();
    expect(validateOptionDrafts([ok, ok, ok, ok].map((d, i) => ({ ...d, name: `A${i}` })))).toBe(
      'tooMany',
    );
    expect(validateOptionDrafts([{ ...ok, name: ' ' }])).toBe('nameRequired');
    expect(validateOptionDrafts([ok, { ...ok, name: 'talla' }])).toBe('nameDuplicate');
    expect(validateOptionDrafts([{ ...ok, values: [{ value: '' }] }])).toBe('valuesRequired');
    expect(validateOptionDrafts([{ ...ok, values: [{ value: 'M' }, { value: 'm ' }] }])).toBe(
      'valueDuplicate',
    );
  });

  it('counts the combinations still without a variant', () => {
    const variants = [
      variant('1', [
        ['size', 'Talla', 'm', 'M'],
        ['color', 'Color', 'red', 'Rojo'],
      ]),
      variant(
        '2',
        [
          ['color', 'Color', 'blue', 'Azul'],
          ['size', 'Talla', 'm', 'M'],
        ],
        { status: 'ARCHIVED' },
      ),
      variant('default', []),
    ];
    expect(missingCombinations(options, variants)).toBe(2);
    expect(missingCombinations([], variants)).toBe(0);
  });

  it('labels a variant by its values in axis order, else suffix, else SKU', () => {
    const v = variant('1', [
      ['color', 'Color', 'red', 'Rojo'],
      ['size', 'Talla', 'm', 'M'],
    ]);
    expect(variantLabel(v, options)).toBe('M / Rojo');
    expect(variantLabel(variant('2', [], { name_suffix: '500 g' }))).toBe('500 g');
    expect(variantLabel(variant('3', []))).toBe('SKU-3');
  });

  it('sorts default first, then active, then by label', () => {
    const list = [
      variant('b', [['size', 'Talla', 's', 'S']], { status: 'ARCHIVED' }),
      variant('c', [['size', 'Talla', 'm', 'M']]),
      variant('a', [['size', 'Talla', 'l', 'L']], { is_default: true }),
    ];
    expect(sortVariants(list, options).map((v) => v.id)).toEqual(['a', 'c', 'b']);
  });
});
