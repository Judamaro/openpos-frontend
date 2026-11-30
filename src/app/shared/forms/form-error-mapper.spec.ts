// SPDX-License-Identifier: AGPL-3.0-or-later
import { FormControl, FormGroup } from '@angular/forms';
import { ApiError } from '@core/api/problem';
import { applyApiErrors, firstServerErrorKey, toSnakePath } from './form-error-mapper';

const err = (errors: { field: string; code: string; message: string }[]) =>
  new ApiError({ status: 422, code: 'VALIDATION_FAILED', errors });

const makeForm = () =>
  new FormGroup({
    business: new FormGroup({
      tax_id: new FormControl(''),
      legal_name: new FormControl(''),
    }),
    admin: new FormGroup({ password: new FormControl('') }),
    note: new FormControl(''),
  });

describe('FormErrorMapper', () => {
  it('normalises field paths to snake_case', () => {
    expect(toSnakePath('Business.TaxId')).toBe('business.tax_id');
    expect(toSnakePath('$.admin.password')).toBe('admin.password');
    expect(toSnakePath('items[2].qty')).toBe('items.2.qty');
  });

  it('applies nested errors to the matching controls', () => {
    const form = makeForm();
    const { mapped, unmapped } = applyApiErrors(
      form,
      err([
        { field: 'business.tax_id', code: 'INVALID_TAX_ID', message: 'bad nit' },
        { field: 'admin.password', code: 'PASSWORD_TOO_SHORT', message: 'short' },
      ]),
    );
    expect(mapped).toHaveLength(2);
    expect(unmapped).toHaveLength(0);
    expect(form.get('business.tax_id')!.errors).toMatchObject({
      server: 'bad nit',
      serverCode: 'INVALID_TAX_ID',
    });
    expect(form.get('business.tax_id')!.touched).toBe(true);
    expect(firstServerErrorKey(form)).toBe('business');
  });

  it('falls back to a unique control with the last segment and reports the rest as unmapped', () => {
    const form = makeForm();
    const { mapped, unmapped } = applyApiErrors(
      form,
      err([
        { field: 'password', code: 'X', message: 'm' },
        { field: 'unknown_field', code: 'Y', message: 'n' },
      ]),
    );
    expect(mapped.map((m) => m.field)).toEqual(['password']);
    expect(unmapped.map((m) => m.field)).toEqual(['unknown_field']);
    expect(form.get('admin.password')!.errors?.['server']).toBe('m');
  });

  it('honours aliases and clears the server error when the user edits the field', () => {
    const form = new FormGroup({ next: new FormControl('') });
    applyApiErrors(form, err([{ field: 'new', code: 'PASSWORD_TOO_SHORT', message: 'short' }]), {
      new: 'next',
    });
    expect(form.controls.next.errors?.['server']).toBe('short');
    form.controls.next.setValue('longer');
    expect(form.controls.next.errors).toBeNull();
  });
});
