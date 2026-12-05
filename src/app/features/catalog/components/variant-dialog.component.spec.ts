// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { provideTransloco } from '@jsverse/transloco';
import { of, throwError } from 'rxjs';
import { ApiError } from '@core/api/problem';
import { Product, Variant } from '../data/models';
import { ProductsApi } from '../data/products.api';
import { VariantDialogComponent } from './variant-dialog.component';

const variant = (extra: Partial<Variant> = {}): Variant => ({
  id: 'v1',
  sku: 'CAM-M-ROJO',
  name_suffix: 'M / Rojo',
  price: '50000.0000',
  cost: '20000.0000',
  is_default: false,
  low_stock_threshold: null,
  status: 'ACTIVE',
  barcodes: [{ code: 'ABC-1', symbology: 'CODE128' }],
  option_values: [
    { option_id: 'size', option: 'Talla', value_id: 'm', value: 'M' },
    { option_id: 'color', option: 'Color', value_id: 'red', value: 'Rojo' },
  ],
  version: 4,
  ...extra,
});

const product = {
  id: 'p1',
  variant: variant({ id: 'd', is_default: true, option_values: [] }),
  options: [
    {
      id: 'size',
      name: 'Talla',
      position: 0,
      values: [
        { id: 'm', value: 'M', sort_order: 0 },
        { id: 'l', value: 'L', sort_order: 1 },
      ],
    },
    {
      id: 'color',
      name: 'Color',
      position: 1,
      values: [{ id: 'red', value: 'Rojo', sort_order: 0 }],
    },
  ],
} as unknown as Product;

interface View {
  form: { controls: { option_values: { controls: Record<string, FormControl<string | null>> } } };
  submit: () => Promise<void>;
}

describe('VariantDialogComponent', () => {
  function setup(api: Record<string, ReturnType<typeof vi.fn>>, editing: Variant | null) {
    TestBed.configureTestingModule({
      providers: [
        provideTransloco({ config: { availableLangs: ['es'], defaultLang: 'es', prodMode: true } }),
        { provide: ProductsApi, useValue: api },
      ],
    });
    const fixture = TestBed.createComponent(VariantDialogComponent);
    fixture.componentRef.setInput('product', product);
    fixture.componentRef.setInput('variant', editing);
    fixture.componentRef.setInput('visible', true);
    fixture.detectChanges();
    return { cmp: fixture.componentInstance as unknown as View };
  }

  it('edits only what changed, keeping the symbology of a known barcode', async () => {
    const updateVariant = vi.fn(() => of(variant()));
    const { cmp } = setup({ updateVariant }, variant());
    cmp.form.controls.option_values.controls['size'].setValue('L');
    await cmp.submit();
    expect(updateVariant).toHaveBeenCalledWith(
      'v1',
      { option_values: { Talla: 'L', Color: 'Rojo' } },
      4,
    );
  });

  it('checks a stored barcode with its stored symbology', async () => {
    const updateVariant = vi.fn(() => of(variant()));
    // 13 digits with a wrong EAN-13 check digit, stored as CODE128: still valid, and it travels unchanged.
    const stored = variant({ barcodes: [{ code: '1234567890123', symbology: 'CODE128' }] });
    const { cmp } = setup({ updateVariant }, stored);
    cmp.form.controls.option_values.controls['size'].setValue('L');
    await cmp.submit();
    expect(updateVariant).toHaveBeenCalledWith(
      'v1',
      { option_values: { Talla: 'L', Color: 'Rojo' } },
      4,
    );
  });

  it('sees unchanged option values whatever their order on the variant', async () => {
    const updateVariant = vi.fn();
    const reversed = variant();
    reversed.option_values = [...(reversed.option_values ?? [])].reverse();
    const { cmp } = setup({ updateVariant }, reversed);
    await cmp.submit();
    expect(updateVariant).not.toHaveBeenCalled();
  });

  it('after a version conflict the opening cannot save again until reopened', async () => {
    const updateVariant = vi.fn(() => throwError(() => new ApiError({ status: 412 })));
    const { cmp } = setup({ updateVariant }, variant());
    cmp.form.controls.option_values.controls['size'].setValue('L');
    await cmp.submit();
    await cmp.submit();
    expect(updateVariant).toHaveBeenCalledTimes(1);
  });

  it('sends nothing when nothing changed', async () => {
    const updateVariant = vi.fn();
    const { cmp } = setup({ updateVariant }, variant());
    await cmp.submit();
    expect(updateVariant).not.toHaveBeenCalled();
  });

  it('adds a variant with a value for every axis and the default price', async () => {
    const createVariant = vi.fn(() => of(variant()));
    const { cmp } = setup({ createVariant }, null);
    cmp.form.controls.option_values.controls['size'].setValue('L');
    cmp.form.controls.option_values.controls['color'].setValue('Rojo');
    await cmp.submit();
    expect(createVariant).toHaveBeenCalledWith('p1', {
      sku: null,
      price: '50000.0000',
      cost: '20000.0000',
      low_stock_threshold: null,
      barcodes: [],
      option_values: { Talla: 'L', Color: 'Rojo' },
    });
  });

  it('requires a value for every axis', async () => {
    const createVariant = vi.fn();
    const { cmp } = setup({ createVariant }, null);
    cmp.form.controls.option_values.controls['size'].setValue('M');
    await cmp.submit();
    expect(createVariant).not.toHaveBeenCalled();
  });
});
