// SPDX-License-Identifier: AGPL-3.0-or-later
import { FormControl, FormGroup } from '@angular/forms';
import {
  nonTrivialPinValidator,
  passwordNamesValidator,
  taxIdValidator,
  usernameValidator,
} from './validators';

describe('setup validators', () => {
  it('checks the NIT only for Colombia', () => {
    const g = new FormGroup({
      country_code: new FormControl('CO'),
      tax_id: new FormControl('1234', [taxIdValidator('country_code')]),
    });
    g.controls.tax_id.updateValueAndValidity(); // the validator needs the parent, set after construction
    expect(g.controls.tax_id.errors).toEqual({ nit: true });
    g.controls.tax_id.setValue('900123456-8');
    expect(g.controls.tax_id.errors).toBeNull();
    g.controls.tax_id.setValue('1234');
    g.controls.country_code.setValue('MX');
    g.controls.tax_id.updateValueAndValidity();
    expect(g.controls.tax_id.errors).toBeNull();
  });

  it('rejects passwords containing the username or the business name', () => {
    const form = new FormGroup({
      business: new FormGroup({
        legal_name: new FormControl('Mi Tienda S.A.S.'),
        trade_name: new FormControl(''),
      }),
      admin: new FormGroup({
        username: new FormControl('admin'),
        password: new FormControl('', [
          passwordNamesValidator('admin.username', ['business.legal_name', 'business.trade_name']),
        ]),
      }),
    });
    const pwd = form.controls.admin.controls.password;
    pwd.setValue('xAdmin2026!');
    expect(pwd.errors).toEqual({ containsUsername: true });
    pwd.setValue('mitiendasas99');
    expect(pwd.errors).toEqual({ containsBusinessName: true });
    pwd.setValue('caballo-verde-42');
    expect(pwd.errors).toBeNull();
  });

  it('validates the username shape and trivial PINs', () => {
    expect(usernameValidator(new FormControl('ab'))).toEqual({ username: true });
    expect(usernameValidator(new FormControl('juan.perez'))).toBeNull();
    expect(nonTrivialPinValidator(new FormControl('1212'))).toEqual({ trivialPin: true });
    expect(nonTrivialPinValidator(new FormControl('4827'))).toBeNull();
  });
});
