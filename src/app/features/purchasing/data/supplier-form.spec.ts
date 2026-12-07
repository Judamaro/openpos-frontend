// SPDX-License-Identifier: AGPL-3.0-or-later
import { Supplier } from './models';
import { supplierFormValue, toCreateSupplier, toUpdateSupplier } from './supplier-form';

const supplier: Supplier = {
  id: 's1',
  name: 'Distribuidora Sur',
  tax_id: '900.123.456',
  code: 'SUR',
  email: 'ventas@sur.test',
  phone: '+573001234567',
  payment_terms_days: 30,
  notes: null,
  status: 'ACTIVE',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  version: 3,
};

describe('supplier form', () => {
  it('creates with trimmed texts and leaves the empty ones out', () => {
    const v = { ...supplierFormValue(null), name: ' Sur ', code: ' S1 ', email: '  ' };
    expect(toCreateSupplier(v)).toEqual({ name: 'Sur', code: 'S1', payment_terms_days: 0 });
  });

  it('patches only what changed and clears an emptied text with ""', () => {
    const v = { ...supplierFormValue(supplier), email: '', payment_terms_days: 15, notes: ' x ' };
    expect(toUpdateSupplier(v, supplier)).toEqual({
      email: '',
      payment_terms_days: 15,
      notes: 'x',
    });
  });

  it('has nothing to patch when nothing changed', () => {
    expect(toUpdateSupplier(supplierFormValue(supplier), supplier)).toBeNull();
    expect(
      toUpdateSupplier({ ...supplierFormValue(supplier), name: ' Distribuidora Sur ' }, supplier),
    ).toBeNull();
  });

  it('treats empty payment terms as 0', () => {
    const v = { ...supplierFormValue(supplier), payment_terms_days: null };
    expect(toUpdateSupplier(v, supplier)).toEqual({ payment_terms_days: 0 });
  });
});
