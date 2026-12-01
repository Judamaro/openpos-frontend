// SPDX-License-Identifier: AGPL-3.0-or-later
import { AbstractControl, FormArray, FormGroup } from '@angular/forms';
import { Subscription } from 'rxjs';
import { ApiError, FieldError } from '@core/api/problem';

/** Result of mapping: errors that matched no control (show them as a general message). */
export interface MappedErrors {
  mapped: FieldError[];
  unmapped: FieldError[];
}

/** `businessName`, `Business.TaxId` -> `business_name`, `business.tax_id`. */
export function toSnakePath(field: string): string {
  return field
    .replace(/^\$\.?/, '')
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean)
    .map((seg) =>
      seg
        .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
        .replace(/-/g, '_')
        .toLowerCase(),
    )
    .join('.');
}

function resolve(
  form: FormGroup,
  path: string,
  aliases: Record<string, string>,
): AbstractControl | null {
  const target = aliases[path] ?? path;
  const direct = form.get(target);
  if (direct) return direct;
  // Fallback: the last segment as a control name at the top level or in any direct sub-group.
  const last = target.split('.').pop() ?? target;
  const top = form.get(last);
  if (top) return top;
  let found: AbstractControl | null = null;
  let count = 0;
  for (const child of Object.values(form.controls)) {
    if (child instanceof FormGroup) {
      const c = child.get(last);
      if (c) {
        found = c;
        count++;
      }
    }
  }
  return count === 1 ? found : null;
}

/**
 * Applies `ApiError.errors[]` (field in snake_case, may be nested like `business.tax_id`) to a typed form.
 * Each matched control gets `{ server: message, serverCode: code }`, cleared as soon as the user edits it.
 * Aliases map backend paths to form paths (`{ 'new': 'password' }`).
 *
 * @example
 * this.api.post(...).subscribe({ error: (e) => { const { unmapped } = applyApiErrors(this.form, e); ... } });
 */
export function applyApiErrors(
  form: FormGroup,
  error: ApiError | FieldError[],
  aliases: Record<string, string> = {},
): MappedErrors {
  const list = Array.isArray(error) ? error : error.fieldErrors;
  const mapped: FieldError[] = [];
  const unmapped: FieldError[] = [];
  for (const fe of list) {
    const control = resolve(form, toSnakePath(fe.field ?? ''), aliases);
    if (!control) {
      unmapped.push(fe);
      continue;
    }
    control.markAsTouched();
    control.setErrors({ ...(control.errors ?? {}), server: fe.message, serverCode: fe.code });
    const sub: Subscription = control.valueChanges.subscribe(() => {
      if (control.errors?.['server']) {
        const { server: _s, serverCode: _c, ...rest } = control.errors;
        control.setErrors(Object.keys(rest).length ? rest : null);
      }
      sub.unsubscribe();
    });
    mapped.push(fe);
  }
  return { mapped, unmapped };
}

/** Name of the first top-level group/control holding a server error (to jump to that wizard step). */
export function firstServerErrorKey(form: FormGroup): string | null {
  for (const [key, c] of Object.entries(form.controls)) if (hasServerError(c)) return key;
  return null;
}

export function hasServerError(c: AbstractControl): boolean {
  if (c.errors?.['server']) return true;
  if (c instanceof FormGroup) return Object.values(c.controls).some(hasServerError);
  if (c instanceof FormArray) return c.controls.some(hasServerError);
  return false;
}

/**
 * Pins a field-less backend error code to a control (`{ INVALID_TAX_ID: 'tax_id' }`), so the message (taken from
 * `apiErrors.<code>`) shows under the field. Returns true when the code was mapped.
 */
export function applyCodeError(
  form: FormGroup,
  error: ApiError,
  codeFields: Record<string, string>,
): boolean {
  const path = error.code ? codeFields[error.code] : undefined;
  const control = path ? form.get(path) : null;
  if (!control) return false;
  control.markAsTouched();
  control.setErrors({
    ...(control.errors ?? {}),
    server: error.message,
    serverCode: error.code,
  });
  const sub: Subscription = control.valueChanges.subscribe(() => {
    if (control.errors?.['server']) {
      const { server: _s, serverCode: _c, ...rest } = control.errors;
      control.setErrors(Object.keys(rest).length ? rest : null);
    }
    sub.unsubscribe();
  });
  return true;
}
