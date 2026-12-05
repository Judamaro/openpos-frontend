// SPDX-License-Identifier: AGPL-3.0-or-later
import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import {
  Branch,
  CreateBranchRequest,
  CreateRegisterRequest,
  Register,
  UpdateBranchRequest,
  UpdateRegisterRequest,
} from './models';

/** Backend formats (`Branch.CodeRegex`, `Register.CodeRegex`, `Register.PrefixRegex`), checked after upper-casing. */
export const BRANCH_CODE = /^[A-Z0-9-]{2,10}$/;
export const REGISTER_CODE = /^[A-Z0-9-]{1,10}$/;
export const TICKET_PREFIX = /^[A-Z0-9-]{0,10}$/;

/**
 * Matches `re` once trimmed and upper-cased (codes are stored in upper case). A blank value is tested too, so a code
 * of spaces is refused; `TICKET_PREFIX` itself accepts the empty prefix.
 */
export function upperPattern(re: RegExp): ValidatorFn {
  return (c: AbstractControl): ValidationErrors | null => {
    const v = String(c.value ?? '')
      .trim()
      .toUpperCase();
    return re.test(v) ? null : { pattern: true };
  };
}

export interface BranchFormValue {
  code: string;
  name: string;
  address: string;
  phone: string;
  timezone: string | null;
  fiscal_establishment_code: string;
}

export interface RegisterFormValue {
  code: string;
  name: string;
  ticket_prefix: string;
  next_ticket_number: number | null;
}

const text = (s: string): string => s.trim();
const optional = (s: string): string | null => (s.trim() === '' ? null : s.trim());

export function branchFormValue(b: Branch | null): BranchFormValue {
  return {
    code: b?.code ?? '',
    name: b?.name ?? '',
    address: b?.address ?? '',
    phone: b?.phone ?? '',
    timezone: b?.timezone ?? null,
    fiscal_establishment_code: b?.fiscal_establishment_code ?? '',
  };
}

export function toCreateBranch(v: BranchFormValue): CreateBranchRequest {
  return {
    code: text(v.code).toUpperCase(),
    name: text(v.name),
    address: optional(v.address),
    phone: optional(v.phone),
    timezone: v.timezone || null,
    fiscal_establishment_code: optional(v.fiscal_establishment_code),
  };
}

/**
 * Only the fields that changed; null when nothing did. A cleared optional text travels as `''` (the backend reads
 * null as "unchanged"); a cleared time zone too, which makes the branch inherit the business one.
 */
export function toUpdateBranch(v: BranchFormValue, b: Branch): UpdateBranchRequest | null {
  const body: UpdateBranchRequest = {};
  if (text(v.name) !== b.name) body.name = text(v.name);
  const optionalFields = ['address', 'phone', 'fiscal_establishment_code'] as const;
  for (const k of optionalFields)
    if (optional(v[k]) !== (b[k] ?? null)) body[k] = optional(v[k]) ?? '';
  if ((v.timezone || null) !== (b.timezone ?? null)) body.timezone = v.timezone || '';
  return Object.keys(body).length ? body : null;
}

export function registerFormValue(r: Register | null): RegisterFormValue {
  return {
    code: r?.code ?? '',
    name: r?.name ?? '',
    ticket_prefix: r?.ticket_prefix ?? '',
    next_ticket_number: r?.next_ticket_number ?? null,
  };
}

export function toCreateRegister(v: RegisterFormValue, branchId: string): CreateRegisterRequest {
  return {
    branch_id: branchId,
    code: text(v.code).toUpperCase(),
    name: text(v.name),
    ticket_prefix: text(v.ticket_prefix).toUpperCase(),
    next_ticket_number: v.next_ticket_number,
  };
}

export function toUpdateRegister(v: RegisterFormValue, r: Register): UpdateRegisterRequest | null {
  const body: UpdateRegisterRequest = {};
  if (text(v.name) !== r.name) body.name = text(v.name);
  const prefix = text(v.ticket_prefix).toUpperCase();
  if (prefix !== r.ticket_prefix) body.ticket_prefix = prefix;
  if (v.next_ticket_number !== null && v.next_ticket_number !== r.next_ticket_number)
    body.next_ticket_number = v.next_ticket_number;
  return Object.keys(body).length ? body : null;
}
