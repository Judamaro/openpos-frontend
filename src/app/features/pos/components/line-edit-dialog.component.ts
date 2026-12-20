// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  model,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { TextareaModule } from 'primeng/textarea';
import { AuthStore } from '@core/auth/auth.store';
import { isApiError } from '@core/api/problem';
import { UomPipe } from '@shared/pipes/uom.pipe';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { SaleLine, UpdateLineRequest } from '@shared/sales/sale.models';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { MoneyInputComponent } from '@shared/ui/money-input/money-input.component';
import { compareDecimals, parseDecimal, toFixedDecimal } from '@shared/util/decimal';
import { PosStore } from '../state/pos.store';

/** Why a typed quantity is not valid (null = valid). UNIT products need whole numbers, WEIGHT up to 3 decimals, max 99 999. */
export function quantityProblem(
  text: string,
  sellBy: 'UNIT' | 'WEIGHT',
): 'invalid' | 'integer' | null {
  const q = parseDecimal(text);
  if (!q || q.lte(0) || q.gt(99999)) return 'invalid';
  if (sellBy === 'UNIT' && !q.round(0).eq(q)) return 'integer';
  if (!q.round(3).eq(q)) return 'invalid';
  return null;
}

/** POS-01: quantity, manual unit price (needs `sales.price.override` or a supervisor) and note of one line. */
@Component({
  selector: 'app-line-edit-dialog',
  imports: [
    UomPipe,
    FormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    InputTextModule,
    MessageModule,
    TextareaModule,
    MoneyInputComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [closeAriaLabel]="'common.close' | transloco"
      [(visible)]="visible"
      [modal]="true"
      [header]="line()?.name ?? ''"
      [style]="{ width: '26rem' }"
      [breakpoints]="breakpoints"
      data-testid="line-dialog"
    >
      <form class="form-stack" (ngSubmit)="save()" novalidate>
        @if (error(); as e) {
          <p-message severity="error" data-testid="line-error">{{ e }}</p-message>
        }
        <div class="form-field">
          <label for="ln-qty"
            >{{ 'pos.cart.quantity' | transloco }} ({{ line()?.uom | uom }})</label
          >
          <input
            pInputText
            id="ln-qty"
            inputmode="decimal"
            autocomplete="off"
            [ngModel]="quantity()"
            (ngModelChange)="quantity.set($event)"
            [ngModelOptions]="{ standalone: true }"
            data-testid="line-qty-input"
          />
          @if (quantityError(); as q) {
            <small class="err" role="alert">{{ 'pos.cart.qtyError.' + q | transloco }}</small>
          }
        </div>
        <div class="form-field">
          <label for="ln-price">
            {{ 'pos.cart.unitPrice' | transloco }}
            @if (!canOverride()) {
              <i class="pi pi-lock" [title]="'pos.cart.needsSupervisor' | transloco"></i>
            }
          </label>
          <app-money-input
            inputId="ln-price"
            [ngModel]="price()"
            (ngModelChange)="price.set($event)"
            [ngModelOptions]="{ standalone: true }"
            data-testid="line-price-input"
          />
        </div>
        <div class="form-field">
          <label for="ln-note">{{ 'pos.cart.note' | transloco }}</label>
          <textarea
            pTextarea
            id="ln-note"
            rows="2"
            maxlength="200"
            [ngModel]="note()"
            (ngModelChange)="note.set($event)"
            [ngModelOptions]="{ standalone: true }"
          ></textarea>
        </div>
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
            [label]="'common.save' | transloco"
            [disabled]="!!quantityError()"
            [loading]="store.busy()"
            data-testid="line-save"
          />
        </div>
      </form>
    </p-dialog>
  `,
  styles: `
    .err {
      color: var(--app-danger-text);
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class LineEditDialogComponent {
  protected readonly store = inject(PosStore);
  private readonly auth = inject(AuthStore);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  readonly line = input<SaleLine | null>(null);

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly quantity = signal('');
  protected readonly price = signal<string | null>(null);
  protected readonly note = signal('');
  protected readonly error = signal<string | null>(null);

  protected readonly canOverride = computed(() => this.auth.hasPermission('sales.price.override'));
  protected readonly quantityError = computed(() => {
    const l = this.line();
    return l ? quantityProblem(this.quantity(), l.sell_by) : null;
  });

  constructor() {
    effect(() => {
      const l = this.line();
      if (!this.visible() || !l) return;
      untracked(() => {
        this.quantity.set(String(Number(l.quantity)));
        this.price.set(l.unit_price);
        this.note.set(l.note ?? '');
        this.error.set(null);
      });
    });
  }

  /** Without the permission, the 403 left after the supervisor did not authorize is about the price. */
  private describe(e: unknown, patch: UpdateLineRequest): string | null {
    if (patch.unit_price !== undefined && isApiError(e) && e.code === 'FORBIDDEN')
      return this.i18n.translate('pos.cart.priceNotAuthorized');
    return apiErrorMessage(this.i18n, e);
  }

  protected async save(): Promise<void> {
    const l = this.line();
    if (!l || this.quantityError()) return;
    const patch: UpdateLineRequest = {};
    const q = toFixedDecimal(this.quantity(), 3);
    if (q && compareDecimals(q, l.quantity) !== 0) patch.quantity = q;
    const p = toFixedDecimal(this.price());
    if (p && compareDecimals(p, l.unit_price) !== 0) patch.unit_price = p;
    if ((this.note().trim() || null) !== (l.note ?? null)) patch.note = this.note().trim() || null;
    if (Object.keys(patch).length === 0) {
      this.visible.set(false);
      return;
    }
    this.error.set(null);
    const sale = await this.store.patchLine(l, patch, { inline: true });
    if (sale) this.visible.set(false);
    else this.error.set(this.describe(this.store.lastError(), patch));
  }
}
