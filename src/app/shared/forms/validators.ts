// SPDX-License-Identifier: AGPL-3.0-or-later
import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import { normalizeNit } from '@shared/util/nit';
import { isTrivialPin } from '@shared/util/pin';

/** Control value must equal the sibling control `other` (error `mismatch`). Call `linkMatch` to revalidate on changes. */
export function matchValidator(other: string): ValidatorFn {
  return (c: AbstractControl): ValidationErrors | null => {
    const o = c.parent?.get(other);
    return o && c.value && c.value !== o.value ? { mismatch: true } : null;
  };
}

/** Revalidates `confirm` whenever `source` changes. */
export function linkMatch(source: AbstractControl, confirm: AbstractControl): void {
  source.valueChanges.subscribe(() => confirm.updateValueAndValidity({ emitEvent: false }));
}

/** Revalidates `target` whenever any of `sources` changes (cross-field rules). */
export function revalidateOn(target: AbstractControl, ...sources: AbstractControl[]): void {
  for (const s of sources) s.valueChanges.subscribe(() => target.updateValueAndValidity());
}

/** Tax id of the country in sibling control `countryControl`: Colombian NIT with check digit (error `nit`); other countries pass. */
export function taxIdValidator(countryControl: string): ValidatorFn {
  return (c: AbstractControl): ValidationErrors | null =>
    c.value && c.parent?.get(countryControl)?.value === 'CO' && !normalizeNit(c.value)
      ? { nit: true }
      : null;
}

/** Username shape of the backend: 3 to 64 of a-z, 0-9, `.`, `_`, `-` (error `username`). */
export function usernameValidator(c: AbstractControl): ValidationErrors | null {
  return c.value && !/^[a-z0-9._-]{3,64}$/.test(String(c.value).trim().toLowerCase())
    ? { username: true }
    : null;
}

/** Lowercase without accents or separators, as the backend `PasswordPolicy.Normalize` ("Mi Tienda" ~ "mitienda123"). */
function normalizeName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();
}

/**
 * Password must not contain the username (`containsUsername`) nor a business name (`containsBusinessName`):
 * names shorter than 3 characters are not checked. Mirrors the backend password policy. Paths are resolved
 * from the form root (e.g. `admin.username`, `business.legal_name`).
 */
export function passwordNamesValidator(
  usernamePath: string,
  businessNamePaths: string[],
): ValidatorFn {
  return (c: AbstractControl): ValidationErrors | null => {
    if (!c.value) return null;
    const read = (path: string) => String(c.root.get(path)?.value ?? '');
    const pwd = normalizeName(String(c.value));
    const user = normalizeName(read(usernamePath));
    if (user.length >= 3 && pwd.includes(user)) return { containsUsername: true };
    const hit = businessNamePaths
      .map((path) => normalizeName(read(path)))
      .some((n) => n.length >= 3 && pwd.includes(n));
    return hit ? { containsBusinessName: true } : null;
  };
}

/** PIN that is easy to guess, as the backend rejects it (error `trivialPin`). */
export function nonTrivialPinValidator(c: AbstractControl): ValidationErrors | null {
  return c.value && isTrivialPin(String(c.value)) ? { trivialPin: true } : null;
}
