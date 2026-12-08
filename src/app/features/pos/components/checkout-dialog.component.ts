// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { AuthStore } from '@core/auth/auth.store';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { BRAND_LABELS } from '@shared/sales/card-label';
import { CARD_BRANDS, CardBrand, Sale } from '@shared/sales/sale.models';
import { SalesApi } from '@shared/sales/sales.api';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { MoneyInputComponent } from '@shared/ui/money-input/money-input.component';
import { addDecimals, compareDecimals, isZero } from '@shared/util/decimal';
import { looksLikePan } from '@shared/util/pan';
import { uuid7 } from '@shared/util/uuid7';
import { PosDenomination, PosPaymentMethod } from '../data/models';
import { PosApi } from '../data/pos.api';
import {
  LAST4_PATTERN,
  MAX_PAYMENTS,
  MAX_REFERENCE,
  PaymentDraft,
  summarizePayments,
  suggestedAmount,
  toPaymentRequests,
  validatePayments,
} from '../data/payments-math';
import { readPrintFlag, writePrintFlag } from '../data/print-flag';
import { PosStore } from '../state/pos.store';

/**
 * PAG-01/02/05 checkout: mixed payments (up to 5), cash with the amount handed over and the change, quick bill buttons,
 * reference for card/transfer (rejected on the client when it looks like a card number). Completes the sale with
 * `If-Match` + `Idempotency-Key` through `PosStore.complete`.
 */
@Component({
  selector: 'app-checkout-dialog',
  imports: [
    FormsModule,
    TranslocoPipe,
    ButtonModule,
    CheckboxModule,
    DialogModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    MoneyInputComponent,
    MoneyPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [closable]="!submitting()"
      [header]="'pos.checkout.title' | transloco"
      [style]="{ width: '40rem' }"
      [breakpoints]="breakpoints"
      data-testid="checkout-dialog"
    >
      @if (store.sale(); as sale) {
        <form class="form-stack" (ngSubmit)="confirm()" novalidate>
          <div class="due">
            <span>{{ 'pos.checkout.total' | transloco }}</span>
            <strong data-testid="checkout-total">{{ sale.total | money }}</strong>
          </div>
          @if (roundingShown()) {
            <div class="rounding" data-testid="checkout-rounding">
              {{ 'pos.checkout.rounding' | transloco }}: {{ adjustment() | money }} ·
              {{ 'pos.checkout.payable' | transloco }}
              <strong>{{ summary().payable | money }}</strong>
            </div>
          }

          @if (error(); as e) {
            <p-message severity="error" data-testid="checkout-error">{{ e }}</p-message>
          }

          <div class="methods" role="group" [attr.aria-label]="'pos.checkout.methods' | transloco">
            @for (m of methods(); track m.id) {
              <p-button
                type="button"
                [label]="m.name"
                severity="secondary"
                [outlined]="true"
                [disabled]="drafts().length >= max || submitting()"
                [attr.data-testid]="'checkout-method-' + m.code"
                (onClick)="addRow(m)"
              />
            }
          </div>

          <ul class="rows" data-testid="checkout-rows">
            @for (d of drafts(); track d.id; let i = $index) {
              <li class="row">
                <div class="row__head">
                  <strong>{{ methodName(d) }}</strong>
                  <p-button
                    type="button"
                    icon="pi pi-times"
                    severity="secondary"
                    [text]="true"
                    size="small"
                    [disabled]="submitting()"
                    [ariaLabel]="'common.remove' | transloco"
                    [attr.data-testid]="'checkout-remove-' + i"
                    (onClick)="removeRow(i)"
                  />
                </div>
                <div class="form-field">
                  <label [for]="'pay-amount-' + i">
                    {{
                      (d.kind === 'CASH' ? 'pos.checkout.received' : 'pos.checkout.amount')
                        | transloco
                    }}
                  </label>
                  <app-money-input
                    [inputId]="'pay-amount-' + i"
                    [ngModel]="d.amount"
                    (ngModelChange)="setAmount(i, $event)"
                    [ngModelOptions]="{ standalone: true }"
                    [attr.data-testid]="'checkout-amount-' + i"
                  />
                </div>
                @if (d.kind === 'CASH') {
                  <div class="bills" [attr.data-testid]="'checkout-bills-' + i">
                    <p-button
                      type="button"
                      size="small"
                      severity="secondary"
                      [label]="'pos.checkout.exact' | transloco"
                      [attr.data-testid]="'checkout-exact-' + i"
                      (onClick)="setAmount(i, exactFor(i))"
                    />
                    @for (b of bills(); track b.value) {
                      <p-button
                        type="button"
                        size="small"
                        severity="secondary"
                        [outlined]="true"
                        [label]="b.value | money"
                        [attr.data-testid]="'checkout-bill-' + i + '-' + billKey(b)"
                        (onClick)="setAmount(i, b.value)"
                      />
                    }
                  </div>
                } @else {
                  @if (d.kind === 'CARD') {
                    <div class="card-fields">
                      <div class="form-field">
                        <label [for]="'pay-brand-' + i">{{
                          'pos.checkout.cardBrand' | transloco
                        }}</label>
                        <p-select
                          [inputId]="'pay-brand-' + i"
                          [options]="brandOptions()"
                          optionLabel="label"
                          optionValue="value"
                          [showClear]="true"
                          [placeholder]="'pos.checkout.cardBrandPlaceholder' | transloco"
                          [ngModel]="d.cardBrand ?? null"
                          (ngModelChange)="setCardBrand(i, $event)"
                          [ngModelOptions]="{ standalone: true }"
                          [attr.data-testid]="'checkout-brand-' + i"
                        />
                      </div>
                      <div class="form-field">
                        <label [for]="'pay-last4-' + i">{{
                          'pos.checkout.last4' | transloco
                        }}</label>
                        <input
                          pInputText
                          [id]="'pay-last4-' + i"
                          autocomplete="off"
                          inputmode="numeric"
                          maxlength="4"
                          [ngModel]="d.last4 ?? ''"
                          (ngModelChange)="setLast4(i, $event)"
                          [ngModelOptions]="{ standalone: true }"
                          [attr.data-testid]="'checkout-last4-' + i"
                        />
                      </div>
                    </div>
                  }
                  @if (needsReference(d)) {
                    <div class="form-field">
                      <label [for]="'pay-ref-' + i">{{
                        'pos.checkout.reference' | transloco
                      }}</label>
                      <input
                        pInputText
                        [id]="'pay-ref-' + i"
                        autocomplete="off"
                        [maxLength]="refMax"
                        [ngModel]="d.reference"
                        (ngModelChange)="setReference(i, $event)"
                        [ngModelOptions]="{ standalone: true }"
                        [attr.data-testid]="'checkout-reference-' + i"
                      />
                      <small class="hint">{{ 'pos.checkout.referenceHint' | transloco }}</small>
                    </div>
                  }
                }
                @if (rowError(i); as re) {
                  <small class="err" role="alert" [attr.data-testid]="'checkout-row-error-' + i">{{
                    re
                  }}</small>
                }
              </li>
            }
          </ul>

          <dl class="summary" data-testid="checkout-summary">
            <div>
              <dt>{{ 'pos.checkout.remaining' | transloco }}</dt>
              <dd data-testid="checkout-remaining">{{ summary().remaining | money }}</dd>
            </div>
            <div class="change">
              <dt>{{ 'pos.checkout.change' | transloco }}</dt>
              <dd data-testid="checkout-change">{{ summary().change | money }}</dd>
            </div>
          </dl>

          <label class="print" for="pos-print">
            <p-checkbox
              [binary]="true"
              [ngModel]="print()"
              (ngModelChange)="setPrint($event)"
              [ngModelOptions]="{ standalone: true }"
              inputId="pos-print"
              data-testid="checkout-print"
            />
            {{ 'pos.checkout.print' | transloco }}
          </label>

          <div class="actions">
            <p-button
              type="button"
              severity="secondary"
              [outlined]="true"
              [disabled]="submitting()"
              [label]="'common.cancel' | transloco"
              (onClick)="visible.set(false)"
            />
            <p-button
              type="submit"
              icon="pi pi-check"
              [label]="'pos.checkout.confirm' | transloco"
              [disabled]="!!issue() || submitting()"
              [loading]="submitting()"
              data-testid="checkout-confirm"
            />
          </div>
        </form>
      }
    </p-dialog>
  `,
  styles: `
    .due {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      font-size: 1.1rem;
    }
    .due strong {
      font-size: 2rem;
      font-variant-numeric: tabular-nums;
    }
    .rounding {
      color: var(--p-text-muted-color);
      font-size: 0.9rem;
    }
    .methods {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .rows {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }
    .row {
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-border-radius-md, 8px);
      padding: 0.6rem 0.75rem;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }
    .row__head {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .bills {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
    }
    .hint {
      color: var(--p-text-muted-color);
    }
    .card-fields {
      display: grid;
      grid-template-columns: 2fr 1fr;
      gap: 0.5rem;
    }
    .err {
      color: var(--app-danger-text);
    }
    .summary {
      margin: 0;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.75rem;
    }
    .summary div {
      display: flex;
      flex-direction: column;
    }
    .summary dt {
      color: var(--p-text-muted-color);
      font-size: 0.85rem;
    }
    .summary dd {
      margin: 0;
      font-size: 1.5rem;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .summary .change dd {
      color: var(--p-primary-color);
    }
    .print {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class CheckoutDialogComponent {
  protected readonly store = inject(PosStore);
  private readonly api = inject(PosApi);
  private readonly sales = inject(SalesApi);
  private readonly auth = inject(AuthStore);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  /** The completed sale (the page shows its receipt). */
  readonly completed = output<Sale>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly max = MAX_PAYMENTS;
  protected readonly refMax = MAX_REFERENCE;

  protected readonly methods = signal<PosPaymentMethod[]>([]);
  protected readonly denominations = signal<PosDenomination[]>([]);
  protected readonly drafts = signal<PaymentDraft[]>([]);
  protected readonly adjustment = signal('0.0000');
  protected readonly print = signal(readPrintFlag());
  protected readonly submitting = signal(false);
  protected readonly error = signal<string | null>(null);
  private readonly serverRowErrors = signal<Record<number, string>>({});

  protected readonly summary = computed(() =>
    summarizePayments(this.store.sale()?.total ?? '0', this.adjustment(), this.drafts()),
  );
  protected readonly roundingShown = computed(
    () => !isZero(this.adjustment()) && !this.drafts().some((d) => d.kind !== 'CASH'),
  );
  protected readonly bills = computed(() =>
    this.denominations()
      .filter((d) => d.kind === 'BILL')
      .sort((a, b) => compareDecimals(a.value, b.value)),
  );
  protected readonly brandOptions = computed(() =>
    CARD_BRANDS.map((b) => ({
      value: b,
      label: b === 'OTHER' ? this.i18n.translate('pos.checkout.brandOther') : BRAND_LABELS[b],
    })),
  );
  protected readonly issue = computed(() => {
    if (this.drafts().some((_, i) => this.panRow(i))) return 'reference';
    return validatePayments(this.drafts(), this.summary());
  });

  /** The sale the payments were entered for; null while closed. */
  private openedFor: string | null = null;
  /** Identifies one opening: bumped on every open and close, so a slow load of an earlier opening is discarded. */
  private opening = 0;

  constructor() {
    // The payments belong to the sale the dialog was opened for: if another one takes its place (e.g. a conflict
    // reload finds the bill was split and the next bill comes up), the dialog closes and is opened again for it.
    effect(() => {
      const visible = this.visible();
      const id = this.store.sale()?.id ?? null;
      untracked(() => {
        if (!visible) {
          this.openedFor = null;
          this.opening++;
        } else if (this.openedFor === null) void this.open();
        else if (id !== this.openedFor) {
          this.opening++;
          this.visible.set(false);
        }
      });
    });
  }

  private async open(): Promise<void> {
    const sale = this.store.sale();
    if (!sale) return;
    this.openedFor = sale.id;
    const opening = ++this.opening;
    this.error.set(null);
    this.serverRowErrors.set({});
    this.drafts.set([]);
    this.methods.set([]); // nothing from an earlier opening can be used while this one loads
    this.adjustment.set('0.0000');
    const [methods, denominations, preview] = await Promise.all([
      firstValueFrom(this.api.paymentMethods(this.auth.branchId())).catch(() => []),
      firstValueFrom(this.api.denominations(sale.currency)).catch(() => []),
      firstValueFrom(this.sales.previewPricing(previewRequest(sale))).catch(() => null),
    ]);
    if (opening !== this.opening) return; // closed or opened again meanwhile: this data is for another sale
    this.methods.set(methods.filter((m) => !m.plugin_provider));
    this.denominations.set(denominations);
    if (preview) this.adjustment.set(preview.cash_rounding_adjustment);
    // Cash first, for exactly what is due: Enter completes the most common sale.
    const cash = this.methods().find((m) => m.kind === 'CASH');
    if (cash && this.drafts().length === 0) this.addRow(cash);
  }

  protected addRow(m: PosPaymentMethod): void {
    if (this.drafts().length >= MAX_PAYMENTS) return;
    const first = this.drafts().length === 0;
    const total = this.store.sale()?.total ?? '0';
    const amount = first
      ? m.kind === 'CASH'
        ? addDecimals(total, this.adjustment())
        : total
      : suggestedAmount(this.summary());
    this.drafts.update((l) => [
      ...l,
      {
        id: uuid7(),
        methodId: m.id,
        kind: m.kind,
        requiresReference: m.requires_reference,
        amount: amount && !isZero(amount) ? amount : null,
        reference: '',
        cardBrand: null,
        last4: '',
      },
    ]);
  }

  protected removeRow(i: number): void {
    this.drafts.update((l) => l.filter((_, idx) => idx !== i));
    this.serverRowErrors.set({});
  }

  protected setAmount(i: number, value: string | null): void {
    this.drafts.update((l) => l.map((d, idx) => (idx === i ? { ...d, amount: value } : d)));
    this.error.set(null);
  }

  protected setReference(i: number, value: string): void {
    this.drafts.update((l) => l.map((d, idx) => (idx === i ? { ...d, reference: value } : d)));
    this.error.set(null);
    this.serverRowErrors.set({});
  }

  protected setCardBrand(i: number, value: CardBrand | null): void {
    this.drafts.update((l) => l.map((d, idx) => (idx === i ? { ...d, cardBrand: value } : d)));
    this.error.set(null);
    this.serverRowErrors.set({});
  }

  protected setLast4(i: number, value: string): void {
    this.drafts.update((l) => l.map((d, idx) => (idx === i ? { ...d, last4: value } : d)));
    this.error.set(null);
    this.serverRowErrors.set({});
  }

  protected setPrint(v: boolean): void {
    this.print.set(v);
    writePrintFlag(v);
  }

  /** What this cash row would need to be exact: the due amount minus what the other cash rows hand over. */
  protected exactFor(i: number): string {
    const others = this.drafts().filter((d, idx) => idx !== i && d.kind === 'CASH');
    const s = summarizePayments(this.store.sale()?.total ?? '0', this.adjustment(), [
      ...this.drafts().filter((d) => d.kind !== 'CASH'),
      ...others,
    ]);
    return s.remaining;
  }

  protected billKey(b: PosDenomination): string {
    return String(Number(b.value));
  }

  protected needsReference(d: PaymentDraft): boolean {
    return d.requiresReference || d.kind === 'TRANSFER';
  }

  protected methodName(d: PaymentDraft): string {
    return this.methods().find((m) => m.id === d.methodId)?.name ?? d.kind;
  }

  private panRow(i: number): boolean {
    return looksLikePan(this.drafts()[i]?.reference);
  }

  protected rowError(i: number): string | null {
    if (this.panRow(i)) return this.i18n.translate('pos.checkout.panRejected');
    const d = this.drafts()[i];
    const last4 = d?.kind === 'CARD' ? (d.last4 ?? '').trim() : '';
    if (last4 && !LAST4_PATTERN.test(last4)) {
      return this.i18n.translate('pos.checkout.last4Invalid');
    }
    return this.serverRowErrors()[i] ?? null;
  }

  protected async confirm(): Promise<void> {
    if (this.issue() || this.submitting()) return;
    const sale = this.store.sale();
    if (!sale || sale.id !== this.openedFor) return;
    this.submitting.set(true);
    this.error.set(null);
    this.serverRowErrors.set({});
    try {
      const done = await this.store.complete({
        payments: toPaymentRequests(this.drafts(), this.summary()),
        print: this.print(),
      });
      this.visible.set(false);
      this.completed.emit(done);
    } catch (e) {
      this.error.set(this.describe(e));
    } finally {
      this.submitting.set(false);
    }
  }

  private describe(e: unknown): string {
    if (isApiError(e)) {
      const rows: Record<number, string> = {};
      for (const f of e.fieldErrors) {
        const m = /^payments\[(\d+)\]/.exec(f.field ?? '');
        if (m) rows[Number(m[1])] = f.message;
      }
      this.serverRowErrors.set(rows);
      if (e.code === 'PAYMENT_INSUFFICIENT') {
        return this.i18n.translate('pos.checkout.insufficient', {
          pending: e.extra<string>('pending') ?? '',
        });
      }
    }
    return apiErrorMessage(this.i18n, e);
  }
}

/** Preview request that mirrors the cart (explicit prices and discounts) to learn the cash rounding the server will apply. */
export function previewRequest(sale: Sale) {
  return {
    lines: sale.lines.map((l) => ({
      variant_id: l.variant_id,
      unit_price: l.unit_price,
      quantity: l.quantity,
      no_discount: l.no_discount,
      ...(l.discount ? { discount: { type: l.discount.type, value: l.discount.value } } : {}),
    })),
    ...(sale.document_discount
      ? {
          document_discount: {
            type: sale.document_discount.type,
            value: sale.document_discount.value,
          },
        }
      : {}),
  };
}
