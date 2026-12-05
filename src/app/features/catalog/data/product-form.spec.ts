// SPDX-License-Identifier: AGPL-3.0-or-later
import { Product } from './models';
import {
  ProductFormValue,
  effectiveUom,
  normalizeBarcodes,
  toCreateRequest,
  toFormValue,
  toUpdateRequest,
} from './product-form';

const product: Product = {
  id: 'p1',
  category_id: 'c1',
  name: 'Gaseosa',
  description: null,
  brand: 'Acme',
  tax_profile_id: null,
  track_stock: true,
  sell_by: 'UNIT',
  uom: 'unit',
  allow_zero_price: false,
  allow_negative_stock: false,
  no_discount: false,
  image_asset_id: null,
  status: 'ACTIVE',
  updated_at: '2026-01-01T00:00:00Z',
  version: 3,
  variant: {
    id: 'v1',
    sku: 'BEB-0001',
    name_suffix: null,
    price: '3500.0000',
    cost: '2100.0000',
    is_default: true,
    low_stock_threshold: '12.000',
    status: 'ACTIVE',
    barcodes: [{ code: '7702004003508', symbology: 'EAN13' }],
    option_values: [],
    version: 7,
  },
};

const blankValue = (over: Partial<ProductFormValue> = {}): ProductFormValue => ({
  ...toFormValue(null),
  name: '  Café 500 g ',
  price: '12000.0000',
  cost: '8000.0000',
  ...over,
});

describe('product form mapping', () => {
  it('create payload carries the product, the default variant and its barcodes', () => {
    const body = toCreateRequest(
      blankValue({
        sku: '',
        brand: ' ',
        low_stock_threshold: 5,
        barcodes: [
          { code: ' 7702004003508 ', symbology: 'EAN13' },
          { code: '7702004003508', symbology: 'EAN13' },
          { code: '', symbology: 'EAN13' },
        ],
      }),
      { productId: 'P', variantId: 'V' },
    );
    expect(body.id).toBe('P');
    expect(body.name).toBe('Café 500 g');
    expect(body.brand).toBeNull();
    expect(body.sell_by).toBe('UNIT');
    expect(body.uom).toBe('unit');
    expect(body.variant).toEqual({
      id: 'V',
      sku: null,
      name_suffix: null,
      price: '12000.0000',
      cost: '8000.0000',
      low_stock_threshold: '5',
      barcodes: [{ code: '7702004003508', symbology: 'EAN13' }],
    });
  });

  it('weight products keep a weight unit; unit products always use "unit"', () => {
    expect(effectiveUom('UNIT', 'kg')).toBe('unit');
    expect(effectiveUom('WEIGHT', 'lb')).toBe('lb');
    expect(effectiveUom('WEIGHT', 'unit')).toBe('kg');
  });

  it('PATCH is null when nothing changed', () => {
    expect(toUpdateRequest(toFormValue(product), product)).toBeNull();
  });

  it('PATCH never carries price or cost, even if the form value has them edited', () => {
    const v = { ...toFormValue(product), name: 'Gaseosa 400', price: '1.0000', cost: '1.0000' };
    const body = toUpdateRequest(v, product);
    expect(body).toEqual({ name: 'Gaseosa 400' });
    expect(JSON.stringify(body)).not.toMatch(/price|cost/);
  });

  it('PATCH sends only changed fields, nulls to clear and the variant block', () => {
    const v = {
      ...toFormValue(product),
      brand: '',
      category_id: null,
      sku: 'BEB-0002',
      low_stock_threshold: null,
      barcodes: [
        { code: '7702004003508', symbology: 'EAN13' as const },
        { code: '96385074', symbology: 'EAN8' as const },
      ],
    };
    expect(toUpdateRequest(v, product)).toEqual({
      brand: null,
      category_id: null,
      variant: {
        sku: 'BEB-0002',
        low_stock_threshold: null,
        barcodes: [
          { code: '7702004003508', symbology: 'EAN13' },
          { code: '96385074', symbology: 'EAN8' },
        ],
      },
    });
  });

  it('switching to weight sends sell_by and uom together; the threshold goes as a number', () => {
    const v = {
      ...toFormValue(product),
      sell_by: 'WEIGHT' as const,
      uom: 'kg',
      low_stock_threshold: 3.5,
    };
    expect(toUpdateRequest(v, product)).toEqual({
      sell_by: 'WEIGHT',
      uom: 'kg',
      variant: { low_stock_threshold: 3.5 },
    });
  });

  it('normalizeBarcodes trims, drops blanks and duplicates', () => {
    expect(
      normalizeBarcodes([
        { code: ' A ', symbology: 'CODE128' },
        { code: 'A', symbology: 'CODE128' },
        { code: ' ', symbology: 'CODE128' },
      ]),
    ).toEqual([{ code: 'A', symbology: 'CODE128' }]);
  });
});
