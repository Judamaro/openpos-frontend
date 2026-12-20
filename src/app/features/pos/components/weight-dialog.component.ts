// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { fromBig, toBig, toFixedDecimal } from '@shared/util/decimal';
import { PosVariant } from '../data/models';
import { quantityProblem } from './line-edit-dialog.component';

/** Asks the quantity (weight) of a product sold by WEIGHT before adding it to the cart. */
@Component({
  selector: 'app-weight-dialog',
  imports: [FormsModule, MoneyPipe, TranslocoPipe, ButtonModule, DialogModule, InputTextModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [closeAriaLabel]="'common.close' | transloco"
      [(visible)]="visible"
      [modal]="true"
      [header]="variant()?.display_name ?? ''"
      [style]="{ width: '22rem' }"
      [breakpoints]="breakpoints"
      data-testid="weight-dialog"
    >
      <form class="form-stack" (ngSubmit)="confirm()" novalidate>
        <div class="form-field">
          <label for="wt-qty">{{ 'pos.weight.label' | transloco }} ({{ variant()?.uom }})</label>
          <input
            pInputText
            id="wt-qty"
            inputmode="decimal"
            autocomplete="off"
            [ngModel]="text()"
            (ngModelChange)="text.set($event)"
            [ngModelOptions]="{ standalone: true }"
            [attr.aria-invalid]="wrong() ? 'true' : null"
            data-testid="weight-input"
          />
          @if (wrong()) {
            <small class="err" role="alert" data-testid="weight-error">{{
              'pos.cart.qtyError.invalid' | transloco
            }}</small>
          }
        </div>
        @if (variant(); as v) {
          <div class="amount">
            <span class="muted">{{ v.price | money }} / {{ v.uom }}</span>
            <output for="wt-qty" data-testid="weight-amount">{{ amount() | money }}</output>
          </div>
        }
        <div class="actions">
          <p-button
            type="button"
            severity="secondary"
            [outlined]="true"
            [label]="'common.cancel' | transloco"
            (onClick)="visible.set(false)"
          />
          <p-button
            type="submit"
            [label]="'pos.weight.add' | transloco"
            [disabled]="!valid()"
            data-testid="weight-submit"
          />
        </div>
      </form>
    </p-dialog>
  `,
  styles: `
    .err {
      color: var(--app-danger-text);
    }
    .amount {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
    }
    .amount output {
      font-size: 1.5rem;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .muted {
      color: var(--p-text-muted-color);
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class WeightDialogComponent {
  readonly visible = model(false);
  readonly variant = input<PosVariant | null>(null);
  readonly confirmed = output<{ variant: PosVariant; quantity: string }>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly text = signal('');
  protected readonly valid = computed(() => quantityProblem(this.text(), 'WEIGHT') === null);

  protected readonly wrong = computed(() => !!this.text().trim() && !this.valid());

  /** What that weight costs before discounts and extras, as it is typed. */
  protected readonly amount = computed(() => {
    const q = this.valid() ? toFixedDecimal(this.text(), 3) : null;
    const price = this.variant()?.price;
    return q && price ? fromBig(toBig(price).times(toBig(q))) : '0';
  });

  constructor() {
    effect(() => {
      if (this.visible()) untracked(() => this.text.set(''));
    });
  }

  protected confirm(): void {
    const v = this.variant();
    const q = toFixedDecimal(this.text(), 3);
    if (!v || !q || !this.valid()) return;
    this.confirmed.emit({ variant: v, quantity: q });
    this.visible.set(false);
  }
}
