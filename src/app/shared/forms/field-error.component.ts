// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl } from '@angular/forms';
import { TranslocoService } from '@jsverse/transloco';
import { startWith, switchMap } from 'rxjs';

/** Shows the first error of a control: server error (from `applyApiErrors`) or a standard validator. */
@Component({
  selector: 'app-field-error',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (message(); as m) {
      <small class="field-error" role="alert">{{ m }}</small>
    }
  `,
  styles: `
    .field-error {
      color: var(--app-danger-text);
      display: block;
      margin-top: 0.25rem;
    }
  `,
})
export class FieldErrorComponent {
  private readonly i18n = inject(TranslocoService);
  readonly control = input.required<AbstractControl>();
  /** `blur`: only once the field was left (touched); `change` (default): also while it is being edited. */
  readonly showOn = input<'blur' | 'change'>('change');

  private readonly tick = toSignal(
    toObservable(this.control).pipe(
      switchMap((c) => c.events),
      startWith(null),
    ),
    { initialValue: null },
  );
  private readonly lang = toSignal(this.i18n.langChanges$, {
    initialValue: this.i18n.getActiveLang(),
  });

  protected readonly message = computed(() => {
    this.tick();
    this.lang();
    const c = this.control();
    const shown = this.showOn() === 'blur' ? c.touched : c.touched || c.dirty;
    if (!c.errors || !shown) return null;
    const e = c.errors;
    if (e['server']) {
      const key = 'apiErrors.' + String(e['serverCode']);
      const t = this.i18n.translate(key);
      return t !== key ? t : String(e['server']);
    }
    // Text typed in a numeric field that is not a number: it must not read as an empty, required field.
    if (e['invalidNumber']) return this.i18n.translate('forms.errors.invalid');
    if (e['required']) return this.i18n.translate('forms.errors.required');
    if (e['minlength'])
      return this.i18n.translate('forms.errors.minlength', { n: e['minlength'].requiredLength });
    if (e['maxlength'])
      return this.i18n.translate('forms.errors.maxlength', { n: e['maxlength'].requiredLength });
    if (e['email']) return this.i18n.translate('forms.errors.email');
    if (e['pattern']) return this.i18n.translate('forms.errors.pattern');
    if (e['mismatch']) return this.i18n.translate('forms.errors.mismatch');
    for (const key of ['nit', 'username', 'containsUsername', 'containsBusinessName', 'trivialPin'])
      if (e[key]) return this.i18n.translate('forms.errors.' + key);
    return this.i18n.translate('forms.errors.invalid');
  });
}
