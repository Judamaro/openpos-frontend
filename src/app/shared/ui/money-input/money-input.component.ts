// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  forwardRef,
  inject,
  input,
  signal,
} from '@angular/core';
import {
  AbstractControl,
  ControlValueAccessor,
  NG_VALIDATORS,
  NG_VALUE_ACCESSOR,
  ValidationErrors,
  Validator,
} from '@angular/forms';
import Big from 'big.js';
import { InputTextModule } from 'primeng/inputtext';
import { BusinessSettingsStore } from '@core/settings/business-settings.store';
import { parseDecimal, fromBig } from '@shared/util/decimal';

/**
 * Money field whose model value is a decimal STRING (never a number): `"11900.0000"`, or `null` when empty.
 * Text that is not a number (`"2000x"`) also gives `null`, but the control gets an `invalidNumber` error, so it is never
 * taken for an empty field.
 * Accepts `,` or `.` as decimal separator. `decimals` defaults to the backend money scale (4).
 */
@Component({
  selector: 'app-money-input',
  imports: [InputTextModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => MoneyInputComponent), multi: true },
    { provide: NG_VALIDATORS, useExisting: forwardRef(() => MoneyInputComponent), multi: true },
  ],
  template: `
    <input
      pInputText
      type="text"
      inputmode="decimal"
      autocomplete="off"
      class="money-input"
      [id]="inputId()"
      [attr.aria-label]="ariaLabel()"
      [placeholder]="placeholder()"
      [value]="text()"
      [disabled]="disabled()"
      (input)="onInput($any($event.target).value)"
      (blur)="onBlur()"
    />
  `,
  styles: `
    :host {
      display: block;
    }
    .money-input {
      width: 100%;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
  `,
})
export class MoneyInputComponent implements ControlValueAccessor, Validator {
  private readonly settings = inject(BusinessSettingsStore);

  readonly decimals = input(4);
  readonly placeholder = input('');
  readonly inputId = input<string | null>(null);
  readonly ariaLabel = input<string | null>(null);

  protected readonly text = signal('');
  protected readonly disabled = signal(false);

  private onChange: (v: string | null) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  writeValue(value: string | null): void {
    const big = parseDecimal(value);
    this.text.set(big ? this.display(big) : '');
  }
  registerOnChange(fn: (v: string | null) => void): void {
    this.onChange = fn;
  }
  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }
  setDisabledState(d: boolean): void {
    this.disabled.set(d);
  }
  validate(_c: AbstractControl): ValidationErrors | null {
    const raw = this.text().trim();
    return raw && !parseDecimal(raw) ? { invalidNumber: true } : null;
  }

  protected onInput(raw: string): void {
    this.text.set(raw);
    const big = parseDecimal(raw);
    this.onChange(big ? fromBig(big, this.decimals()) : null);
  }

  protected onBlur(): void {
    const big = parseDecimal(this.text());
    if (big) this.text.set(this.display(big));
    this.onTouched();
  }

  /** Shows the currency's minor units unless the value carries more precision. */
  private display(big: Big): string {
    const minor = this.settings.minorUnits();
    return big.round(minor).eq(big) ? big.toFixed(minor) : big.toString();
  }
}
