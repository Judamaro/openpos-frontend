// SPDX-License-Identifier: AGPL-3.0-or-later
import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { SelectButtonModule } from 'primeng/selectbutton';
import Big from 'big.js';
import { firstValueFrom } from 'rxjs';
import { ApiError, isApiError } from '@core/api/problem';
import { AuthStore } from '@core/auth/auth.store';
import { BusinessSettingsStore } from '@core/settings/business-settings.store';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { MoneyPipe, formatMoney } from '@shared/pipes/money.pipe';
import { QtyPipe } from '@shared/pipes/qty.pipe';
import { BRAND_LABELS } from '@shared/sales/card-label';
import { CARD_BRANDS, CardBrand, Sale } from '@shared/sales/sale.models';
import { SalesApi } from '@shared/sales/sales.api';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { MoneyInputComponent } from '@shared/ui/money-input/money-input.component';
import { addDecimals, compareDecimals, fromBig, isZero, toBig } from '@shared/util/decimal';
import { looksLikePan } from '@shared/util/pan';
import { isOutcomeUnknown } from '@shared/util/submit-attempt';
import { uuid7 } from '@shared/util/uuid7';
import { addDaysIso, dayInZone, zonedDayStartIso } from '@shared/util/zoned-time';
import { PosDenomination, PosPaymentMethod } from '../data/models';
import { PosApi } from '../data/pos.api';
import {
  LAST4_PATTERN,
  MAX_PAYMENTS,
  PaymentDraft,
  isUnlikelyChange,
  summarizePayments,
  suggestedAmount,
  toPaymentRequests,
  validateInstallment,
  validatePayments,
  validateRows,
} from '../data/payments-math';
import { readPrintFlag, writePrintFlag } from '../data/print-flag';
import { hasFinePointer } from './list-keys';
import { LayawayService } from '../state/layaway.service';
import { PosStore } from '../state/pos.store';

/** Backend `LayawayRules.MaxDays`: the furthest expiry of a layaway. */
const LAYAWAY_MAX_DAYS = 365;

interface Shortage {
  name: string;
  requested: string;
  available: string;
  /** The line of the cart to go to, when the sale is the one on screen. */
  lineId: string | null;
}

export type CheckoutMode = 'sale' | 'layaway';

/**
 * PAG-01/02/05 checkout: mixed payments (up to 5), cash with the amount handed over and the change, quick bill buttons,
 * reference for card/transfer (rejected on the client when it looks like a card number). Completes the sale with
 * `If-Match` + `Idempotency-Key` through `PosStore.complete`.
 *
 * PAG-03: in "layaway" mode the payments are a deposit that leaves a balance (`PosStore.startLayaway`): it needs an
 * identified customer, no store credit, and at least the minimum deposit (checked by the server, DEPOSIT_TOO_LOW; shown
 * beforehand when the cashier can read the sales settings). The expiry is optional (today + `layaway_days` by default).
 * With `payFor` set the dialog takes a payment on that layaway instead (`LayawayService.pay`): it may leave a balance,
 * and the one that reaches it completes the sale.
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
    SelectButtonModule,
    MoneyInputComponent,
    MoneyPipe,
    QtyPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [closeAriaLabel]="'common.close' | transloco"
      [(visible)]="visible"
      [modal]="true"
      [closable]="!submitting()"
      [header]="'pos.checkout.title' | transloco"
      [style]="{ width: '40rem' }"
      [breakpoints]="breakpoints"
      [focusOnShow]="false"
      data-testid="checkout-dialog"
    >
      @if (target(); as sale) {
        <form
          #form
          tabindex="-1"
          class="form-stack"
          (ngSubmit)="confirm()"
          (keydown.enter)="onEnter($event)"
          novalidate
        >
          <div class="top">
            @if (installment()) {
              <div class="layaway-info" data-testid="checkout-layaway-info">
                <span>{{ sale.customer?.display_name }}</span>
                <span>
                  {{ 'pos.layaway.total' | transloco }} {{ sale.total | money }} ·
                  {{ 'pos.layaway.paid' | transloco }} {{ sale.paid_total | money }}
                </span>
              </div>
            } @else {
              <p-selectbutton
                [options]="modeOptions()"
                optionLabel="label"
                optionValue="value"
                [allowEmpty]="false"
                [ngModel]="mode()"
                (ngModelChange)="setMode($event)"
                [ngModelOptions]="{ standalone: true }"
                [disabled]="submitting()"
                [ariaLabel]="'pos.layaway.mode' | transloco"
                data-testid="checkout-mode"
              />
            }
            <div class="due pos-till">
              <span>{{
                (installment()
                  ? 'pos.layaway.balance'
                  : rounded()
                    ? 'pos.checkout.payable'
                    : 'pos.checkout.total'
                ) | transloco
              }}</span>
              <strong data-testid="checkout-total">{{
                (rounded() ? summary().payable : due()) | money
              }}</strong>
              @if (rounded()) {
                <small class="hint" data-testid="checkout-rounding">
                  {{ 'pos.checkout.total' | transloco }} {{ due() | money }} ·
                  {{ 'pos.checkout.rounding' | transloco }} {{ adjustment() | money }}
                </small>
              }
            </div>
          </div>
          @if (layaway()) {
            @if (!store.hasCustomer()) {
              <p-message severity="warn" data-testid="checkout-layaway-customer">
                <span>{{ 'pos.layaway.customerRequired' | transloco }}</span>
                <p-button
                  type="button"
                  size="small"
                  [text]="true"
                  icon="pi pi-user"
                  [label]="'pos.layaway.chooseCustomer' | transloco"
                  data-testid="checkout-layaway-choose-customer"
                  (onClick)="chooseCustomer.emit()"
                />
              </p-message>
            }
            @if (minimumDeposit(); as min) {
              <div class="rounding" data-testid="checkout-layaway-minimum">
                {{ 'pos.layaway.minimum' | transloco: { percent: minPercent() } }}:
                <strong>{{ min | money }}</strong>
              </div>
            }
            <div class="form-field expiry">
              <label for="layaway-expiry">{{ 'pos.layaway.expiry' | transloco }}</label>
              <input
                pInputText
                id="layaway-expiry"
                type="date"
                [min]="expiryMin()"
                [max]="expiryMax()"
                [ngModel]="expiry()"
                (ngModelChange)="setExpiry($event)"
                [ngModelOptions]="{ standalone: true }"
                data-testid="checkout-layaway-expiry"
              />
              <small class="hint">{{ 'pos.layaway.expiryHint' | transloco }}</small>
            </div>
          }

          @if (error(); as e) {
            <p-message severity="error" data-testid="checkout-error">
              @if (shortages().length) {
                <ul class="shortages" data-testid="checkout-shortages">
                  @for (s of shortages(); track $index) {
                    <li>
                      <span>{{
                        'pos.checkout.shortage'
                          | transloco
                            : {
                                name: s.name,
                                requested: (s.requested | qty),
                                available: (s.available | qty),
                              }
                      }}</span>
                      @if (s.lineId; as id) {
                        <p-button
                          type="button"
                          size="small"
                          severity="danger"
                          [outlined]="true"
                          [label]="'pos.checkout.showLine' | transloco"
                          [ariaLabel]="('pos.checkout.showLine' | transloco) + ': ' + s.name"
                          data-testid="checkout-show-line"
                          (onClick)="showLine.emit(id)"
                        />
                      }
                    </li>
                  }
                </ul>
              } @else {
                {{ e }}
                @if (serverMinimum(); as min) {
                  <p-button
                    type="button"
                    size="small"
                    severity="danger"
                    [outlined]="true"
                    [label]="'pos.layaway.useMinimum' | transloco: { minimum: (min | money) }"
                    data-testid="checkout-use-minimum"
                    (onClick)="useMinimum(min)"
                  />
                }
              }
            </p-message>
          }

          <div class="methods" role="group" [attr.aria-label]="'pos.checkout.methods' | transloco">
            @for (m of usableMethods(); track m.id) {
              <p-button
                type="button"
                [label]="m.name"
                severity="secondary"
                [outlined]="true"
                [pt]="{ root: { 'aria-pressed': inUse(m) } }"
                [disabled]="drafts().length >= max || submitting()"
                [attr.data-testid]="'checkout-method-' + m.code"
                (onClick)="pickMethod(m)"
              />
            }
            @if (canMix()) {
              <small class="hint mix" data-testid="checkout-mix-hint">{{
                'pos.checkout.mixHint' | transloco
              }}</small>
            }
          </div>

          <ul class="rows" data-testid="checkout-rows">
            @for (d of drafts(); track d.id; let i = $index) {
              <li class="row" [attr.data-row]="d.id">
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
                <div class="fields">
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
                      data-amount
                      [attr.data-testid]="'checkout-amount-' + i"
                    />
                  </div>
                  @if (d.kind !== 'CASH' && needsReference(d)) {
                    <div class="form-field">
                      <label [for]="'pay-ref-' + i"
                        >{{ 'pos.checkout.reference' | transloco }}
                        <span class="required-mark" aria-hidden="true">*</span></label
                      >
                      <input
                        pInputText
                        [id]="'pay-ref-' + i"
                        autocomplete="off"
                        aria-required="true"
                        [attr.aria-describedby]="'pay-ref-hint-' + i"
                        data-reference
                        [ngModel]="d.reference"
                        (ngModelChange)="setReference(i, $event)"
                        [ngModelOptions]="{ standalone: true }"
                        [attr.data-testid]="'checkout-reference-' + i"
                      />
                      <small class="hint" [id]="'pay-ref-hint-' + i">{{
                        'pos.checkout.referenceHint' | transloco
                      }}</small>
                    </div>
                  }
                </div>
                @if (d.kind === 'CASH') {
                  <div class="bills" [attr.data-testid]="'checkout-bills-' + i">
                    @if (!layaway()) {
                      <p-button
                        type="button"
                        size="small"
                        severity="secondary"
                        [outlined]="true"
                        [pt]="{ root: { 'aria-pressed': isExact(i) } }"
                        [label]="'pos.checkout.exact' | transloco"
                        [attr.data-testid]="'checkout-exact-' + i"
                        (onClick)="setAmount(i, exactFor(i))"
                      />
                    } @else if (minimumDeposit(); as min) {
                      <p-button
                        type="button"
                        size="small"
                        severity="secondary"
                        [outlined]="true"
                        [label]="'pos.layaway.useMinimum' | transloco: { minimum: (min | money) }"
                        [attr.data-testid]="'checkout-minimum-' + i"
                        (onClick)="setAmount(i, min)"
                      />
                    }
                    @for (b of bills(); track b.value) {
                      <p-button
                        type="button"
                        size="small"
                        severity="secondary"
                        [outlined]="true"
                        [label]="(billsIn(d) ? '+ ' : '') + (b.value | money)"
                        [attr.data-testid]="'checkout-bill-' + i + '-' + billKey(b)"
                        (onClick)="addBill(i, b.value)"
                      />
                    }
                  </div>
                } @else {
                  @if (d.kind === 'CARD') {
                    <div class="card-fields">
                      <div class="form-field">
                        <label [for]="'pay-brand-' + i" [id]="'pay-brand-label-' + i">{{
                          'pos.checkout.cardBrand' | transloco
                        }}</label>
                        <p-select
                          [inputId]="'pay-brand-' + i"
                          [ariaLabelledBy]="'pay-brand-label-' + i"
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
                          data-last4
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
                }
                @if (rowError(i); as re) {
                  <small class="err" role="alert" [attr.data-testid]="'checkout-row-error-' + i">{{
                    re
                  }}</small>
                }
              </li>
            }
          </ul>

          <p class="sr-only" role="status" data-testid="checkout-status">{{ spoken() }}</p>

          <div class="foot pos-till">
            @if (unlikelyChange()) {
              <p-message severity="warn" data-testid="checkout-unlikely-change">
                <label class="unlikely" for="pos-unlikely">
                  <p-checkbox
                    [binary]="true"
                    [ngModel]="changeAccepted()"
                    (ngModelChange)="changeAccepted.set($event)"
                    [ngModelOptions]="{ standalone: true }"
                    inputId="pos-unlikely"
                    data-testid="checkout-accept-change"
                  />
                  {{
                    'pos.checkout.unlikelyChange'
                      | transloco
                        : {
                            received: (summary().tendered | money),
                            change: (summary().change | money),
                          }
                  }}
                </label>
              </p-message>
            }

            <div class="outcome">
              <dl class="summary" data-testid="checkout-summary">
                @if (layaway()) {
                  <div>
                    <dt>{{ 'pos.layaway.deposit' | transloco }}</dt>
                    <dd data-testid="checkout-deposit">{{ deposit() | money }}</dd>
                  </div>
                  <div>
                    <dt>{{ 'pos.layaway.balance' | transloco }}</dt>
                    <dd data-testid="checkout-balance">{{ summary().remaining | money }}</dd>
                  </div>
                } @else if (pending()) {
                  <div>
                    <dt>{{ 'pos.checkout.remaining' | transloco }}</dt>
                    <dd data-testid="checkout-remaining">{{ summary().remaining | money }}</dd>
                  </div>
                } @else if (summary().hasCash) {
                  <div class="change">
                    <dt>{{ 'pos.checkout.change' | transloco }}</dt>
                    <dd data-testid="checkout-change">{{ summary().change | money }}</dd>
                  </div>
                }
              </dl>
              @if (visibleIssue(); as why) {
                <span class="why" data-testid="checkout-issue">{{ why }}</span>
              }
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
            </div>
            <div class="actions">
              <p-button
                class="cancel"
                type="button"
                severity="secondary"
                [outlined]="true"
                [disabled]="submitting()"
                [label]="'common.cancel' | transloco"
                (onClick)="visible.set(false)"
              />
              <p-button
                type="submit"
                [icon]="layaway() ? 'pi pi-bookmark' : 'pi pi-check'"
                [label]="(layaway() ? 'pos.layaway.confirm' : 'pos.checkout.confirm') | transloco"
                [disabled]="!!issue() || submitting()"
                [loading]="submitting()"
                data-testid="checkout-confirm"
              />
            </div>
          </div>
        </form>
      }
    </p-dialog>
  `,
  styles: `
    form:focus {
      outline: none;
    }
    .top {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-start;
      gap: 0.5rem 1rem;
    }
    .due {
      flex: 1 1 14rem;
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      align-items: baseline;
      column-gap: 0.75rem;
      font-size: 1.1rem;
      padding: 0.5rem 0.75rem;
      border-radius: var(--p-border-radius-md, 8px);
    }
    .due strong {
      margin-left: auto;
      font-size: 2.5rem;
      letter-spacing: -0.02em;
      line-height: 1.1;
      font-variant-numeric: tabular-nums;
    }
    .due small {
      flex-basis: 100%;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .rounding {
      color: var(--p-text-muted-color);
      font-size: 0.9rem;
    }
    .layaway-info {
      display: flex;
      flex-direction: column;
      color: var(--p-text-muted-color);
    }
    .layaway-info span:first-child {
      color: var(--p-text-color);
      font-weight: 600;
    }
    .expiry input {
      max-width: 12rem;
    }
    .methods {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
    }
    .mix {
      flex: 1 1 12rem;
      line-height: 1.3;
    }
    /* In use: a method with a payment, or the exact amount. The solid green stays for the charge. */
    :is(.methods, .bills) ::ng-deep button[aria-pressed='true'] {
      border-color: var(--p-primary-color);
      background: color-mix(in srgb, var(--p-primary-color) 10%, transparent);
      color: var(--p-text-color);
      font-weight: 600;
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
    /* With a mouse; the page gives 44 px to fingers. */
    @media not (any-pointer: coarse) {
      .bills ::ng-deep .p-button {
        min-height: 2.25rem;
      }
    }
    .hint {
      color: var(--p-text-muted-color);
    }
    .fields {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr));
      align-items: start;
      gap: 0.5rem 0.75rem;
    }
    .card-fields {
      display: grid;
      grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
      gap: 0.5rem 0.75rem;
    }
    .why {
      flex: 1 1 10rem;
      font-size: 0.9rem;
      line-height: 1.3;
    }
    /* A field that takes the focus is not left under the buttons. */
    form ::ng-deep input {
      scroll-margin-block: 3rem 12rem;
    }
    .shortages {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }
    .shortages li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.25rem 0.75rem;
    }
    .err {
      color: var(--app-danger-text);
    }
    .outcome {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem 1rem;
      min-height: 2.25rem;
    }
    .summary {
      margin: 0;
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem 1.25rem;
    }
    .summary:empty {
      display: none;
    }
    .summary div {
      display: flex;
      align-items: baseline;
      gap: 0.5rem;
    }
    .summary dt {
      color: var(--p-text-muted-color);
    }
    .summary dd {
      margin: 0;
      font-size: 2rem;
      line-height: 1.15;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .summary .change dd {
      color: var(--p-primary-color);
    }
    .print,
    .unlikely {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 0.5rem;
    }
    @media (any-pointer: coarse) {
      .print,
      .unlikely {
        min-height: 2.75rem;
      }
    }
    @media (max-width: 479px) {
      .card-fields {
        grid-template-columns: minmax(0, 1fr);
      }
      /* One row for the ticket and the charge; the X of the dialog cancels. */
      .cancel {
        display: none;
      }
    }
    /* The change or what is missing, the ticket and the buttons stay in sight while the rest scrolls. */
    .foot {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      --pad: var(--p-dialog-content-padding-bottom, var(--p-overlay-modal-padding));
      position: sticky;
      bottom: calc(-1 * var(--pad)); /* over the padding of the dialog, too */
      z-index: 1;
      margin: 0 calc(-1 * var(--pad)) calc(-1 * var(--pad));
      padding: 0.75rem var(--pad) var(--pad);
      border-radius: 0 0 calc(var(--p-dialog-border-radius) - 1px)
        calc(var(--p-dialog-border-radius) - 1px);
    }
    @media (max-height: 28rem) {
      .foot {
        position: static;
      }
    }
    @media (max-width: 767px) {
      .why {
        flex-basis: 100%;
        order: -1;
      }
      .actions p-button:last-child {
        flex: 1;
      }
      .actions p-button:last-child ::ng-deep button {
        width: 100%;
      }
    }
  `,
})
export class CheckoutDialogComponent {
  protected readonly store = inject(PosStore);
  private readonly api = inject(PosApi);
  private readonly sales = inject(SalesApi);
  private readonly auth = inject(AuthStore);
  private readonly layaways = inject(LayawayService);
  private readonly business = inject(BusinessSettingsStore);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  /** PAG-03: a layaway (PARTIALLY_PAID) to take a payment on, instead of the sale on screen. */
  readonly payFor = input<Sale | null>(null);
  /** The completed sale, or the layaway just started (the page shows its receipt). */
  readonly completed = output<Sale>();
  /** A layaway needs an identified customer: the page closes this dialog and opens the customer finder. */
  readonly chooseCustomer = output<void>();
  /** Closes this dialog and goes to a line of the cart (the one without stock). */
  readonly showLine = output<string>();
  /** The layaway of `payFor` changed meanwhile (412): the page reads it again; the payments typed are kept. */
  readonly layawayChanged = output<string>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly max = MAX_PAYMENTS;

  protected readonly methods = signal<PosPaymentMethod[]>([]);
  protected readonly denominations = signal<PosDenomination[]>([]);
  protected readonly drafts = signal<PaymentDraft[]>([]);
  protected readonly adjustment = signal('0.0000');
  protected readonly print = signal(readPrintFlag());
  protected readonly submitting = signal(false);
  protected readonly error = signal<string | null>(null);
  /** The lines the server refused for lack of stock, named as in the cart. */
  protected readonly shortages = signal<Shortage[]>([]);
  /** The minimum deposit the server asked for when it refused the one typed. */
  protected readonly serverMinimum = signal<string | null>(null);
  private readonly serverRowErrors = signal<Record<number, string>>({});
  protected readonly mode = signal<CheckoutMode>('sale');
  /** A payment on an existing layaway (`payFor`). */
  protected readonly installment = computed(() => !!this.payFor());
  /** The sale being paid: the layaway of `payFor`, or the draft on screen. */
  protected readonly target = computed(() => this.payFor() ?? this.store.sale());
  /** What is due: the balance of a layaway, or the total of the sale. */
  protected readonly due = computed(() => {
    const t = this.target();
    if (!t) return '0';
    return this.installment() ? (t.layaway_balance ?? '0') : t.total;
  });
  protected readonly layaway = computed(() => this.mode() === 'layaway');
  /** `YYYY-MM-DD` in the business timezone, or '' for the default expiry. */
  protected readonly expiry = signal('');
  /** `layaway_min_deposit_percent`, when the cashier can read the sales settings. */
  protected readonly minPercent = signal<string | null>(null);
  protected readonly modeOptions = computed(() => [
    { value: 'sale' as const, label: this.i18n.translate('pos.layaway.modeSale') },
    { value: 'layaway' as const, label: this.i18n.translate('pos.layaway.modeLayaway') },
  ]);
  /** A layaway is paid with money, never with store credit (METHOD_NOT_ALLOWED). */
  protected readonly usableMethods = computed(() =>
    this.layaway() || this.installment()
      ? this.methods().filter((m) => m.kind !== 'STORE_CREDIT')
      : this.methods(),
  );
  private readonly today = computed(() => dayInZone(this.business.timezone()));
  protected readonly expiryMin = computed(() => addDaysIso(this.today(), 1) ?? '');
  protected readonly expiryMax = computed(() => addDaysIso(this.today(), LAYAWAY_MAX_DAYS) ?? '');
  /** What the deposit adds up to: what is paid, never the change (a deposit that leaves change covers the whole sale). */
  protected readonly deposit = computed(() =>
    fromBig(toBig(this.summary().nonCash).plus(toBig(this.summary().tendered))),
  );
  /** `total x percent / 100`, rounded half away from zero to the currency (backend `LayawayRules.MinimumDeposit`). */
  protected readonly minimumDeposit = computed(() => {
    const percent = this.minPercent();
    const total = this.store.sale()?.total;
    if (percent === null || !total || isZero(percent) || this.installment()) return null;
    return fromBig(
      toBig(total)
        .times(toBig(percent))
        .div(100)
        .round(this.business.minorUnits(), Big.roundHalfUp),
    );
  });
  /** A layaway takes no cash rounding here: the server applies it to the payment that completes it. */
  private readonly rounding = computed(() =>
    this.layaway() || this.installment() ? '0' : this.adjustment(),
  );
  protected readonly summary = computed(() =>
    summarizePayments(this.due(), this.rounding(), this.drafts()),
  );
  protected readonly roundingShown = computed(
    () => !isZero(this.adjustment()) && !this.drafts().some((d) => d.kind !== 'CASH'),
  );
  /** Cash only, rounded: what is collected is not the total of the sale, so it takes its place as the main figure. */
  protected readonly rounded = computed(
    () => this.roundingShown() && this.summary().hasCash && !this.layaway() && !this.installment(),
  );
  /** Something is left to pay: shown in the place of the change, which there is none of until then. */
  protected readonly pending = computed(() => !isZero(this.summary().remaining));
  protected readonly bills = computed(() =>
    this.denominations()
      .filter((d) => d.kind === 'BILL')
      .sort((a, b) => compareDecimals(a.value, b.value)),
  );
  /** The change is larger than any bill: asked before charging, in case the amount received is a slip. */
  protected readonly unlikelyChange = computed(
    () =>
      !this.layaway() &&
      isUnlikelyChange(
        this.summary(),
        this.bills().map((b) => b.value),
      ),
  );
  protected readonly changeAccepted = signal(false);
  /** The cash row whose amount was entered with the bill buttons: the next bill adds to it. */
  private readonly billsRow = signal<string | null>(null);
  /** The only payment, suggested by the dialog, while its amount is untouched. */
  private readonly suggestedRow = signal<string | null>(null);
  private readonly form = viewChild<ElementRef<HTMLElement>>('form');
  private readonly injector = inject(Injector);
  private readonly doc = inject(DOCUMENT);
  protected readonly brandOptions = computed(() =>
    CARD_BRANDS.map((b) => ({
      value: b,
      label: b === 'OTHER' ? this.i18n.translate('pos.checkout.brandOther') : BRAND_LABELS[b],
    })),
  );
  protected readonly issue = computed(() => {
    if (this.drafts().some((_, i) => this.panRow(i))) return 'reference';
    if (this.unlikelyChange() && !this.changeAccepted()) return 'unlikelyChange';
    if (this.installment()) {
      if (this.drafts().some((d) => d.kind === 'STORE_CREDIT')) return 'method';
      return validateInstallment(this.drafts(), this.summary(), 'payment');
    }
    if (this.layaway()) {
      if (!this.store.hasCustomer()) return 'customer';
      if (this.drafts().some((d) => d.kind === 'STORE_CREDIT')) return 'method';
      return validateInstallment(this.drafts(), this.summary(), 'deposit');
    }
    return validatePayments(this.drafts(), this.summary());
  });
  /** Why the payment cannot be confirmed yet, in words; next to the button it explains. */
  protected readonly issueText = computed(() => {
    const issue = this.issue();
    if (!issue || !this.methods().length) return null;
    if (issue === 'fullyPaid') return this.i18n.translate('pos.layaway.fullyPaid');
    const drafts = this.drafts();
    const pan = drafts.some((_, i) => this.panRow(i));
    const row =
      issue === 'amount' || issue === 'reference'
        ? drafts.find((d) => validateRows([d]) === issue)
        : undefined;
    const money = (v: string) =>
      formatMoney(
        v,
        this.target()?.currency ?? this.business.currency(),
        this.business.minorUnits(),
        this.business.locale(),
      );
    return this.i18n.translate(`pos.checkout.issue.${pan ? 'pan' : issue}`, {
      method: row ? this.methodName(row) : '',
      remaining: money(this.summary().remaining),
      overpaid: money(this.summary().overpaid),
    });
  });
  /** The issue shown by the button: what is missing is already in big figures right above it. */
  protected readonly visibleIssue = computed(() =>
    this.issue() === 'insufficient' ? null : this.issueText(),
  );
  /** One payment already covers everything: how to pay with two is not obvious. */
  protected readonly canMix = computed(
    () =>
      !this.layaway() &&
      !this.installment() &&
      this.drafts().length === 1 &&
      isZero(this.summary().remaining) &&
      this.usableMethods().length > 1,
  );
  /** What a screen reader hears once the amounts settle: what is missing, or the change to give back. */
  protected readonly spoken = signal('');

  /** The sale the payments were entered for; null while closed. */
  private openedFor: string | null = null;
  /** Identifies one opening: bumped on every open and close, so a slow load of an earlier opening is discarded. */
  private opening = 0;
  /** The sale of the previous opening. */
  private lastSale: string | null = null;
  /**
   * A payment on a layaway whose outcome is unknown (network failure, 5xx): its rows (and their ids) come back when the
   * dialog is opened again for the same version of that layaway, so confirming again is the same attempt (same
   * Idempotency-Key) and can never charge twice. Cleared once the server gives a definite answer.
   */
  private readonly unresolved = new Map<string, { version: number; drafts: PaymentDraft[] }>();

  constructor() {
    effect((onCleanup) => {
      const s = this.summary();
      const why = this.issueText();
      const text =
        !this.visible() || !this.drafts().length
          ? ''
          : (why ??
            (isZero(s.change)
              ? ''
              : `${this.i18n.translate('pos.checkout.change')} ${formatMoney(
                  s.change,
                  this.target()?.currency ?? this.business.currency(),
                  this.business.minorUnits(),
                  this.business.locale(),
                )}`));
      const timer = setTimeout(() => this.spoken.set(text), 700);
      onCleanup(() => clearTimeout(timer));
    });
    // The payments belong to the sale the dialog was opened for: if another one takes its place (e.g. a conflict
    // reload finds the bill was split and the next bill comes up), the dialog closes and is opened again for it.
    effect(() => {
      const visible = this.visible();
      const id = this.target()?.id ?? null;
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
    const sale = this.target();
    if (!sale) return;
    const installment = this.installment();
    this.openedFor = sale.id;
    // PrimeNG would move the focus when its animation ends, over an amount already being typed: the form takes it at
    // once, and hands it to the amount as soon as there is one.
    afterNextRender(() => this.form()?.nativeElement.focus(), { injector: this.injector });
    const opening = ++this.opening;
    this.error.set(null);
    this.serverRowErrors.set({});
    this.drafts.set([]);
    this.billsRow.set(null);
    this.changeAccepted.set(false);
    this.methods.set([]); // nothing from an earlier opening can be used while this one loads
    this.adjustment.set('0.0000');
    // Reopened for the same sale (e.g. after choosing the customer a layaway needs): the cashier's choice stays.
    if (sale.id !== this.lastSale) {
      this.mode.set('sale');
      this.expiry.set('');
    }
    this.lastSale = sale.id;
    const canReadSettings = !installment && this.auth.hasPermission('settings.payments.manage');
    const [methods, denominations, preview, settings] = await Promise.all([
      firstValueFrom(this.api.paymentMethods(this.auth.branchId())).catch(() => []),
      firstValueFrom(this.api.denominations(sale.currency)).catch(() => []),
      installment
        ? null
        : firstValueFrom(this.sales.previewPricing(previewRequest(sale))).catch(() => null),
      canReadSettings ? firstValueFrom(this.sales.settings()).catch(() => null) : null,
    ]);
    if (opening !== this.opening) return; // closed or opened again meanwhile: this data is for another sale
    this.methods.set(methods.filter((m) => !m.plugin_provider));
    this.denominations.set(denominations);
    // The preview rebuilds modifier sub-lines from the catalog: its rounding is used only if it priced the same total.
    if (preview && compareDecimals(preview.total, sale.total) === 0)
      this.adjustment.set(preview.cash_rounding_adjustment);
    this.minPercent.set(settings?.layaway_min_deposit_percent ?? null);
    const pending = this.unresolved.get(sale.id);
    if (installment && pending?.version === sale.version) {
      this.drafts.set(pending.drafts);
      this.error.set(this.i18n.translate('pos.layaway.unresolved'));
      return;
    }
    this.prefill();
    // Not if the cashier went to another control while this was loading.
    if (this.doc.activeElement === this.form()?.nativeElement) this.focusAmount(0);
  }

  /** Cash first, for exactly what is due (Enter completes the most common sale), or for the minimum deposit. */
  private prefill(): void {
    const cash = this.methods().find((m) => m.kind === 'CASH');
    if (!cash || this.drafts().length > 0) return;
    this.addRow(cash);
    this.suggestedRow.set(this.drafts()[0]?.id ?? null);
  }

  /** The amount of a payment, all selected: type what was received, or just press Enter for the exact one. */
  protected focusAmount(i: number): void {
    if (!hasFinePointer()) return; // the on-screen keyboard would cover the bill buttons
    afterNextRender(
      () =>
        this.form()
          ?.nativeElement.querySelectorAll<HTMLInputElement>('[data-amount] input')
          [i]?.focus(),
      { injector: this.injector },
    );
  }

  /**
   * A method picked. With something left to pay it is one more payment; with nothing left the customer changed their mind,
   * so it takes the place of the last one, for the same part of the bill. An amount nobody touched is replaced too.
   */
  protected pickMethod(m: PosPaymentMethod): void {
    const rows = this.drafts();
    const last = rows.at(-1);
    const untouched = rows.length === 1 && last?.id === this.suggestedRow();
    if (last && (untouched || isZero(this.summary().remaining))) {
      if (last.methodId !== m.id) {
        this.removeRow(rows.length - 1);
        this.billsRow.set(null);
        this.addRow(m);
        if (untouched) this.suggestedRow.set(this.drafts().at(-1)?.id ?? null);
      }
    } else this.addRow(m);
    this.error.set(null);
    this.focusRow(this.drafts().length - 1);
  }

  /** What is left to type in a payment: its reference when the amount is already the suggested one. */
  private focusRow(i: number): void {
    const d = this.drafts()[i];
    if (d?.amount && d.kind !== 'CASH' && this.needsReference(d))
      this.focusField('[data-reference]', d.id);
    else this.focusAmount(i);
  }

  private focusField(field: string, row: string): void {
    if (!hasFinePointer()) return;
    afterNextRender(
      () =>
        this.form()
          ?.nativeElement.querySelector<HTMLElement>(`[data-row="${row}"] ${field}`)
          ?.focus(),
      { injector: this.injector },
    );
  }

  /** Enter in a field with the charge still blocked goes to what blocks it, instead of doing nothing. */
  protected onEnter(e: Event): void {
    const issue = this.issue();
    if (!issue || !(e.target as HTMLElement).matches('input:not([type="checkbox"])')) return;
    e.preventDefault();
    const drafts = this.drafts();
    const wrong = drafts.findIndex((d, i) => validateRows([d]) !== null || this.panRow(i));
    const d = drafts[wrong];
    if (!d) this.focusAmount(drafts.length - 1);
    else if (!d.amount) this.focusAmount(wrong);
    else if (this.panRow(wrong) || validateRows([d]) === 'reference')
      this.focusField('[data-reference]', d.id);
    else this.focusField('[data-last4]', d.id);
  }

  protected setMode(mode: CheckoutMode): void {
    if (mode === this.mode() || this.submitting()) return;
    this.mode.set(mode);
    this.error.set(null);
    this.serverRowErrors.set({});
    this.drafts.set([]);
    this.prefill();
  }

  protected setExpiry(value: string): void {
    this.expiry.set(value ?? '');
    this.error.set(null);
  }

  protected addRow(m: PosPaymentMethod): void {
    if (this.drafts().length >= MAX_PAYMENTS) return;
    const first = this.drafts().length === 0;
    const total = this.due();
    const amount = this.layaway()
      ? first
        ? this.minimumDeposit()
        : null
      : first
        ? m.kind === 'CASH'
          ? addDecimals(total, this.rounding())
          : total
        : // Only a sale paid entirely in cash is rounded: another method covers what is left of the real total.
          suggestedAmount(
            summarizePayments(total, m.kind === 'CASH' ? this.rounding() : '0', this.drafts()),
          );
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
    this.changeAccepted.set(false);
    this.drafts.update((l) => l.filter((_, idx) => idx !== i));
    this.serverRowErrors.set({});
  }

  protected setAmount(i: number, value: string | null): void {
    this.drafts.update((l) => l.map((d, idx) => (idx === i ? { ...d, amount: value } : d)));
    this.error.set(null);
    this.billsRow.set(null);
    this.suggestedRow.set(null);
    this.changeAccepted.set(false); // it was given for the previous amount
  }

  protected billsIn(d: PaymentDraft): boolean {
    return this.billsRow() === d.id;
  }

  /** A bill handed over: the first one replaces the suggested or typed amount, the following ones add up. */
  protected addBill(i: number, value: string): void {
    const row = this.drafts()[i];
    if (!row) return;
    this.setAmount(i, this.billsIn(row) ? addDecimals(row.amount ?? '0', value) : value);
    this.billsRow.set(row.id);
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

  /** What this cash row would need to be exact: what is left to pay without it, with the rounding of a cash payment. */
  protected exactFor(i: number): string {
    const others = this.drafts().map((d, idx) => (idx === i ? { ...d, amount: null } : d));
    return summarizePayments(this.due(), this.rounding(), others).remaining;
  }

  protected isExact(i: number): boolean {
    const amount = this.drafts()[i]?.amount;
    return !!amount && compareDecimals(amount, this.exactFor(i)) === 0;
  }

  protected inUse(m: PosPaymentMethod): boolean {
    return this.drafts().some((d) => d.methodId === m.id);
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
    const sale = this.target();
    if (!sale || sale.id !== this.openedFor) return;
    this.submitting.set(true);
    this.error.set(null);
    this.serverRowErrors.set({});
    // The rows as sent: what is kept for a retry, whatever is typed while the answer is awaited.
    const sent = this.drafts();
    try {
      const payments = toPaymentRequests(sent, this.summary());
      const done = this.installment()
        ? await this.layaways.pay(sale, payments)
        : this.layaway()
          ? await this.store.startLayaway({ payments, expires_at: this.expiresAt() })
          : await this.store.complete({ payments, print: this.print() });
      this.unresolved.delete(sale.id);
      this.visible.set(false);
      this.completed.emit(done);
    } catch (e) {
      this.error.set(this.describe(e));
      if (this.installment()) {
        if (isOutcomeUnknown(e)) {
          this.drafts.set(sent);
          this.unresolved.set(sale.id, { version: sale.version, drafts: sent });
        } else {
          this.unresolved.delete(sale.id);
        }
        // A conflict, or an unknown outcome: the layaway is read again; if the payment went through, its new version
        // shows it (the page closes the dialog when it is no longer in progress).
        if (isVersionConflict(e) || isOutcomeUnknown(e)) this.layawayChanged.emit(sale.id);
      }
    } finally {
      this.submitting.set(false);
      // The button was disabled while it waited and lost the focus: without one, Esc would not close the dialog.
      afterNextRender(
        () => {
          const { activeElement, body } = this.doc;
          if (this.visible() && (!activeElement || activeElement === body))
            this.form()?.nativeElement.focus();
        },
        { injector: this.injector },
      );
    }
  }

  /** The layaway lasts the whole chosen day (until one second before the next, in the business timezone); null for the default. */
  private expiresAt(): string | null {
    const day = this.expiry();
    const next = day ? zonedDayStartIso(day, this.business.timezone(), 1) : null;
    return next ? new Date(Date.parse(next) - 1000).toISOString() : null;
  }

  private describe(e: unknown): string {
    this.shortages.set([]);
    this.serverMinimum.set(null);
    // No answer: charged or not, confirming again is the way to know, and it is the same payment for the server.
    if (isOutcomeUnknown(e))
      return this.i18n.translate(
        this.layaway() || this.installment() ? 'pos.layaway.unresolved' : 'pos.checkout.unresolved',
      );
    // Read again by then: the total on screen is the current one.
    if (isVersionConflict(e) && !this.installment())
      return this.i18n.translate('pos.checkout.changed');
    if (isApiError(e)) {
      if (e.code === 'INSUFFICIENT_STOCK') this.shortages.set(this.shortagesOf(e));
      if (e.code === 'DEPOSIT_TOO_LOW') {
        const minimum = e.extra<string>('minimum');
        if (minimum && this.drafts().length === 1) this.serverMinimum.set(minimum);
        return this.i18n.translate('pos.layaway.depositTooLow', {
          minimum: formatMoney(
            minimum,
            this.business.currency(),
            this.business.minorUnits(),
            this.business.locale(),
          ),
        });
      }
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

  /** The products the server names by SKU, with the name the cashier sees and, for the sale on screen, their line. */
  private shortagesOf(e: ApiError): Shortage[] {
    const lines = this.target()?.lines ?? [];
    const items =
      e.extra<{ variant_id?: string; sku: string; requested: string; available: string }[]>(
        'variants',
      );
    return (Array.isArray(items) ? items : []).map((v) => {
      const line = lines.find((l) => l.variant_id === v.variant_id || l.sku === v.sku);
      return {
        name: line?.name ?? v.sku,
        requested: v.requested,
        available: v.available,
        lineId: this.installment() ? null : (line?.parent_line_id ?? line?.id ?? null),
      };
    });
  }

  /** The deposit is what the customer hands over: it only becomes the minimum if the cashier says so. */
  protected useMinimum(minimum: string): void {
    this.setAmount(0, minimum);
    this.focusAmount(0);
  }
}

/**
 * Preview request that mirrors the cart (explicit prices and discounts) to learn the cash rounding the server will apply.
 * Modifier sub-lines are not lines of their own there: they travel as the `modifiers` of their parent (CAT-05).
 */
export function previewRequest(sale: Sale) {
  const modifiersOf = (id: string): string[] =>
    sale.lines
      .filter((m) => m.is_modifier && m.parent_line_id === id && m.modifier_option_id)
      .map((m) => m.modifier_option_id as string);
  return {
    lines: sale.lines
      .filter((l) => !l.is_modifier)
      .map((l) => {
        const modifiers = modifiersOf(l.id);
        return {
          variant_id: l.variant_id,
          unit_price: l.unit_price,
          quantity: l.quantity,
          no_discount: l.no_discount,
          ...(l.discount ? { discount: { type: l.discount.type, value: l.discount.value } } : {}),
          ...(modifiers.length ? { modifiers } : {}),
        };
      }),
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
