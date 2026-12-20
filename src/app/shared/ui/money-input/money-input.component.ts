// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  forwardRef,
  inject,
  input,
  signal,
  viewChild,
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
 * The amount shows its thousands (`20.000`), also while it is typed: `50000` and `500000` must not look alike. It gets the
 * focus all selected, so typing replaces what it held.
 * Accepts `,` or `.` as decimal separator, except the one that groups thousands in a currency without cents: typing
 * `20.000` pesos is twenty thousand, not twenty. `decimals` defaults to the backend money scale (4).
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
      #box
      pInputText
      type="text"
      inputmode="decimal"
      autocomplete="off"
      class="money-input"
      [id]="inputId()"
      [attr.aria-label]="ariaLabel()"
      [placeholder]="placeholder()"
      [value]="shown()"
      [disabled]="disabled()"
      (input)="onInput($any($event))"
      (focus)="onFocus($any($event.target))"
      (mousedown)="pressed = !focused()"
      (mouseup)="onMouseUp($event)"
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
  private readonly injector = inject(Injector);
  private readonly box = viewChild.required<ElementRef<HTMLInputElement>>('box');

  readonly decimals = input(4);
  readonly placeholder = input('');
  readonly inputId = input<string | null>(null);
  readonly ariaLabel = input<string | null>(null);

  /** What was typed, without thousands and with `.` for the decimals; text that is not a number stays as it is. */
  protected readonly text = signal('');
  private readonly separators = computed(() => separatorsOf(this.settings.locale()));
  protected readonly focused = signal(false);
  /** The click that gives the focus: releasing it must not undo the selection. */
  protected pressed = false;
  protected readonly shown = computed(() => this.format(this.text()));
  protected readonly disabled = signal(false);

  private onChange: (v: string | null) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  writeValue(value: string | null): void {
    const big = parseDecimal(value);
    this.text.set(big ? this.display(big) : '');
    // It got the focus before its value (a form that opens on this field): select what arrives, as `onFocus` does.
    if (this.focused())
      afterNextRender(() => this.focused() && this.box().nativeElement.select(), {
        injector: this.injector,
      });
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

  protected onInput(e: InputEvent): void {
    const el = e.target as HTMLInputElement;
    const { group } = this.separators();
    const caret = el.selectionStart ?? el.value.length;
    const before = [...el.value.slice(0, caret)].filter((c) => c !== group).length;
    const typed = this.read(el.value, caret, e);
    this.text.set(typed.raw);
    // At once and not with the next render, which would leave the caret at the end.
    const shown = this.shown();
    if (el.value !== shown) {
      el.value = shown;
      const to = positionAfter(shown, before - typed.dropped, group);
      el.setSelectionRange(to, to);
    }
    const big = parseDecimal(typed.raw);
    this.onChange(big ? fromBig(big, this.decimals()) : null);
  }

  /** What the field holds after an edit, without the thousands it shows. */
  private read(value: string, caret: number, e: InputEvent): { raw: string; dropped: number } {
    const { group, decimal } = this.separators();
    const strip = (s: string) => s.split(group).join('');
    const key = e.inputType === 'insertText' && e.data?.length === 1 ? e.data : null;
    if (key === '.' || key === ',') {
      const left = strip(value.slice(0, caret - 1));
      const right = strip(value.slice(caret));
      const thousands = key === group && this.settings.minorUnits() === 0 && this.decimals() === 4;
      if (thousands || (left + right).includes(decimal))
        return { raw: (left + right).replace(decimal, '.'), dropped: key === group ? 0 : 1 };
      return { raw: `${left || '0'}.${right}`, dropped: key === group ? -1 : 0 };
    }
    if (key !== null || e.inputType?.startsWith('delete'))
      return { raw: strip(value).replace(decimal, '.'), dropped: 0 };
    // Pasted or set by the browser: the thousands only count as such when they are all in their place.
    const g = group.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const grouped = new RegExp(`^\\d{1,3}(${g}\\d{3})+(\\D\\d*)?$`).test(value.trim());
    return { raw: (grouped ? strip(value) : value).replace(',', '.'), dropped: 0 };
  }

  protected onFocus(el: HTMLInputElement): void {
    this.focused.set(true);
    el.select();
  }

  protected onMouseUp(e: MouseEvent): void {
    if (this.pressed) e.preventDefault();
    this.pressed = false;
  }

  protected onBlur(): void {
    this.focused.set(false);
    const big = parseDecimal(this.text());
    if (big) this.text.set(this.display(big));
    this.onTouched();
  }

  private format(raw: string): string {
    const m = /^(\d+)(?:\.(\d*))?$/.exec(raw);
    if (!m) return raw;
    // Intl formats exact decimal strings without going through a double.
    const whole = new Intl.NumberFormat(this.settings.locale()).format(m[1] as unknown as number);
    return m[2] === undefined ? whole : whole + this.separators().decimal + m[2];
  }

  /** Shows the currency's minor units unless the value carries more precision. */
  private display(big: Big): string {
    const minor = this.settings.minorUnits();
    return big.round(minor).eq(big) ? big.toFixed(minor) : big.toString();
  }
}

function separatorsOf(locale: string): { group: string; decimal: string } {
  const parts = new Intl.NumberFormat(locale).formatToParts(1234567.8);
  return {
    group: parts.find((p) => p.type === 'group')?.value ?? ',',
    decimal: parts.find((p) => p.type === 'decimal')?.value ?? '.',
  };
}

/** The place in `text` right after its first `n` characters, not counting the thousands separators. */
function positionAfter(text: string, n: number, group: string): number {
  let i = 0;
  for (let seen = 0; i < text.length && seen < n; i++) if (text[i] !== group) seen++;
  return i;
}
