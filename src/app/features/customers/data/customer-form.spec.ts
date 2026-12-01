// SPDX-License-Identifier: AGPL-3.0-or-later
import { FormControl, FormGroup } from '@angular/forms';
import { Customer } from '@shared/customers/customer.models';
import {
  CustomerFormValue,
  consentValidator,
  documentPairValidator,
  formFromCustomer,
  toCreateRequest,
  toUpdateRequest,
} from './customer-form';

const customer: Customer = {
  id: 'c1',
  type: 'PERSON',
  full_name: 'Ana Pérez',
  document_type: 'CC',
  document_number: '123456',
  phone_e164: '+573001234567',
  email: 'ana@example.com',
  address: null,
  city: 'Bogotá',
  tax_regime: null,
  marketing_opt_in: false,
  privacy_policy_version: null,
  consent_at: null,
  notes: null,
  is_system: false,
  status: 'ACTIVE',
  anonymized_at: null,
  fiscal_data: null,
  created_at: '2026-12-01T00:00:00Z',
  version: 3,
};

describe('customer form helpers', () => {
  it('create: trims, nulls empty text, drops a half-filled document', () => {
    const v: CustomerFormValue = {
      ...formFromCustomer(customer),
      full_name: '  Ana  ',
      document_type: 'NIT',
      document_number: '  ',
      phone: '',
    };
    const r = toCreateRequest('id-1', v);
    expect(r.full_name).toBe('Ana');
    expect(r.document_type).toBeNull();
    expect(r.document_number).toBeNull();
    expect(r.phone).toBeNull();
    for (const x of Object.values(r)) expect(['string', 'boolean', 'object']).toContain(typeof x);
  });

  it('update: sends only what changed, null clears, the document pair goes together', () => {
    const base = formFromCustomer(customer);
    expect(toUpdateRequest(customer, base)).toEqual({});
    expect(toUpdateRequest(customer, { ...base, email: '' })).toEqual({ email: null });
    expect(toUpdateRequest(customer, { ...base, city: 'Cali', marketing_opt_in: true })).toEqual({
      city: 'Cali',
      marketing_opt_in: true,
    });
    expect(toUpdateRequest(customer, { ...base, document_number: '999999' })).toEqual({
      document_type: 'CC',
      document_number: '999999',
    });
    expect(
      toUpdateRequest(customer, { ...base, document_type: null, document_number: '' }),
    ).toEqual({
      document_type: null,
      document_number: null,
    });
  });

  it('validators: document pair and consent version', () => {
    const g = new FormGroup({
      document_type: new FormControl<string | null>('CC'),
      document_number: new FormControl(''),
      marketing_opt_in: new FormControl(true),
      privacy_policy_version: new FormControl(''),
    });
    expect(documentPairValidator(g)).toEqual({ documentPair: true });
    expect(consentValidator(g)).toEqual({ consentVersion: true });
    g.patchValue({ document_number: '123456', privacy_policy_version: 'v1' });
    expect(documentPairValidator(g)).toBeNull();
    expect(consentValidator(g)).toBeNull();
  });
});
