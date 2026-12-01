// SPDX-License-Identifier: AGPL-3.0-or-later
import { AbstractControl, ValidationErrors } from '@angular/forms';
import {
  CreateCustomerRequest,
  Customer,
  CustomerType,
  UpdateCustomerRequest,
} from '@shared/customers/customer.models';

/** Values of the customer form (text inputs are never null; "" means empty). */
export interface CustomerFormValue {
  type: CustomerType;
  full_name: string;
  document_type: string | null;
  document_number: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  tax_regime: string;
  notes: string;
  marketing_opt_in: boolean;
  privacy_policy_version: string;
}

const text = (v: string): string | null => v.trim() || null;

/** Backend rule: `document_type` and `document_number` go together (INVALID_DOCUMENT / validation otherwise). */
export function documentPairValidator(g: AbstractControl): ValidationErrors | null {
  const type = g.get('document_type')?.value as string | null;
  const number = ((g.get('document_number')?.value as string) ?? '').trim();
  return !!type !== !!number ? { documentPair: true } : null;
}

/** Backend rule: the consent needs the privacy policy version it was given under (`PrivacyPolicyVersionRequired`). */
export function consentValidator(g: AbstractControl): ValidationErrors | null {
  const optIn = g.get('marketing_opt_in')?.value as boolean;
  const version = ((g.get('privacy_policy_version')?.value as string) ?? '').trim();
  return optIn && !version ? { consentVersion: true } : null;
}

export function formFromCustomer(c: Customer): CustomerFormValue {
  return {
    type: c.type,
    full_name: c.full_name,
    document_type: c.document_type,
    document_number: c.document_number ?? '',
    phone: c.phone_e164 ?? '',
    email: c.email ?? '',
    address: c.address ?? '',
    city: c.city ?? '',
    tax_regime: c.tax_regime ?? '',
    notes: c.notes ?? '',
    marketing_opt_in: c.marketing_opt_in,
    privacy_policy_version: c.privacy_policy_version ?? '',
  };
}

/** `POST /customers` body. Only strings and booleans travel here (this module has no decimals). */
export function toCreateRequest(id: string, v: CustomerFormValue): CreateCustomerRequest {
  const hasDoc = !!v.document_type && !!v.document_number.trim();
  return {
    id,
    type: v.type,
    full_name: v.full_name.trim(),
    document_type: hasDoc ? v.document_type : null,
    document_number: hasDoc ? v.document_number.trim() : null,
    phone: text(v.phone),
    email: text(v.email),
    address: text(v.address),
    city: text(v.city),
    tax_regime: text(v.tax_regime),
    notes: text(v.notes),
    marketing_opt_in: v.marketing_opt_in,
    privacy_policy_version: text(v.privacy_policy_version),
  };
}

/**
 * `PATCH /customers/{id}` body with ONLY the fields that changed. Clearable fields (`Patchable<string?>` in the backend)
 * are sent as `null` to clear; `full_name`, `type` and `marketing_opt_in` are plain. The document pair is sent together.
 */
export function toUpdateRequest(original: Customer, v: CustomerFormValue): UpdateCustomerRequest {
  const before = formFromCustomer(original);
  const patch: UpdateCustomerRequest = {};
  if (v.full_name.trim() !== before.full_name) patch.full_name = v.full_name.trim();
  if (v.type !== before.type) patch.type = v.type;
  if (
    v.document_type !== before.document_type ||
    v.document_number.trim() !== before.document_number
  ) {
    const hasDoc = !!v.document_type && !!v.document_number.trim();
    patch.document_type = hasDoc ? v.document_type : null;
    patch.document_number = hasDoc ? v.document_number.trim() : null;
  }
  for (const k of ['phone', 'email', 'address', 'city', 'tax_regime', 'notes'] as const) {
    if (v[k].trim() !== before[k]) patch[k] = text(v[k]);
  }
  if (v.marketing_opt_in !== before.marketing_opt_in) patch.marketing_opt_in = v.marketing_opt_in;
  if (v.privacy_policy_version.trim() !== before.privacy_policy_version) {
    patch.privacy_policy_version = text(v.privacy_policy_version);
  }
  return patch;
}
