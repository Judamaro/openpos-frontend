// SPDX-License-Identifier: AGPL-3.0-or-later
import { CreateSupplierRequest, Supplier, UpdateSupplierRequest } from './models';

/** Backend limits of a supplier (`Supplier.Max*`). */
export const SUPPLIER_LIMITS = { name: 200, tax_id: 30, code: 20, notes: 1000 } as const;

/** Values of the supplier form (text inputs are never null; "" means empty). */
export interface SupplierFormValue {
  name: string;
  tax_id: string;
  code: string;
  email: string;
  phone: string;
  payment_terms_days: number | null;
  notes: string;
}

const TEXTS = ['tax_id', 'code', 'email', 'phone', 'notes'] as const;

export function supplierFormValue(s: Supplier | null): SupplierFormValue {
  return {
    name: s?.name ?? '',
    tax_id: s?.tax_id ?? '',
    code: s?.code ?? '',
    email: s?.email ?? '',
    phone: s?.phone ?? '',
    payment_terms_days: s?.payment_terms_days ?? 0,
    notes: s?.notes ?? '',
  };
}

/** `POST /suppliers`: empty optional texts are left out. */
export function toCreateSupplier(v: SupplierFormValue): CreateSupplierRequest {
  const body: CreateSupplierRequest = { name: v.name.trim() };
  for (const k of TEXTS) {
    const t = v[k].trim();
    if (t) body[k] = t;
  }
  body.payment_terms_days = v.payment_terms_days ?? 0;
  return body;
}

/**
 * `PATCH /suppliers/{id}` with only the fields that changed (`null` when nothing did). An optional text that was
 * emptied travels as `""`, which the backend reads as "clear it" (a missing field stays).
 */
export function toUpdateSupplier(v: SupplierFormValue, s: Supplier): UpdateSupplierRequest | null {
  const before = supplierFormValue(s);
  const body: UpdateSupplierRequest = {};
  if (v.name.trim() !== before.name) body.name = v.name.trim();
  for (const k of TEXTS) {
    const t = v[k].trim();
    if (t !== before[k]) body[k] = t;
  }
  const days = v.payment_terms_days ?? 0;
  if (days !== before.payment_terms_days) body.payment_terms_days = days;
  return Object.keys(body).length ? body : null;
}
