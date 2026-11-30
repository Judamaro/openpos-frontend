// SPDX-License-Identifier: AGPL-3.0-or-later
import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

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
