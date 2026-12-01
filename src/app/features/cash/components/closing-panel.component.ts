// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TextareaModule } from 'primeng/textarea';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { OverrideService } from '@core/override/override.service';
import { CashSession } from '@shared/cash/cash-session.models';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { ConfirmService } from '@shared/ui/confirm.service';
import { MoneyInputComponent } from '@shared/ui/money-input/money-input.component';
import { compareDecimals } from '@shared/util/decimal';
import { CashApi } from '../data/cash.api';
import {
  DenominationCounts,
  closeDifference,
  countTotal,
  differenceKind,
  toBreakdownLines,
} from '../data/cash-math';
import { DeclareResult, Denomination, PaymentMethod } from '../data/models';
import { DenominationCounterComponent } from './denomination-counter.component';

/** What step 3 shows: from the declare response, or rebuilt from the session when a declared closing is resumed. */
export interface ClosingReview {
  expected: string | null;
  counted: string | null;
  difference: string | null;
  tolerance: string;
  outOfTolerance: boolean | null;
  floatLeft: string | null;
  methods: DeclareResult['methods'];
}

/**
 * CAJ-02 closing in three steps: (1) start-closing (new sales are rejected), (2) declare the cash (denominations or
 * a total) and the other payment methods, with the expected amounts hidden when the register uses blind close,
 * (3) review the difference and close with a note; beyond the tolerance the note is required and a supervisor
 * (`cash.difference.approve`) must authorize through the override dialog.
 */
@Component({
  selector: 'app-closing-panel',
  imports: [
    FormsModule,
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    SelectButtonModule,
    TextareaModule,
    MoneyInputComponent,
    MoneyPipe,
    DenominationCounterComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel closing" data-testid="closing-panel">
      <ol class="steps" aria-label="steps">
        @for (n of [1, 2, 3]; track n) {
          <li
            [class.active]="step() === n"
            [class.done]="step() > n"
            [attr.data-testid]="'closing-step-' + n"
          >
            <span class="num">{{ n }}</span>
            {{ 'cash.closing.step' + n | transloco }}
          </li>
        }
      </ol>

      @if (error()) {
        <p-message severity="error" data-testid="closing-error">{{ error() }}</p-message>
      }

      @switch (step()) {
        @case (1) {
          <p>{{ 'cash.closing.startHelp' | transloco }}</p>
          <p-button
            icon="pi pi-lock"
            severity="warn"
            [label]="'cash.closing.start' | transloco"
            [loading]="busy()"
            data-testid="closing-start"
            (onClick)="start()"
          />
        }
        @case (2) {
          <div class="grid">
            <div class="form-stack">
              <h3>{{ 'cash.closing.cashTitle' | transloco }}</h3>
              @if (session().blind_close) {
                <p-message severity="info" data-testid="closing-blind">{{
                  'cash.closing.blindHelp' | transloco
                }}</p-message>
              } @else if (session().summary; as s) {
                <p class="hint" data-testid="closing-expected-hint">
                  {{ 'cash.summary.expected' | transloco }}:
                  <strong>{{ s.expected_cash | money }}</strong>
                </p>
              }
              <p-selectbutton
                [options]="modes()"
                optionLabel="label"
                optionValue="value"
                [ngModel]="mode()"
                (ngModelChange)="mode.set($event)"
                [allowEmpty]="false"
                [ariaLabel]="'cash.open.mode' | transloco"
              />
              @if (mode() === 'amount') {
                <div class="form-field">
                  <label for="closing-counted">{{ 'cash.closing.counted' | transloco }}</label>
                  <app-money-input
                    inputId="closing-counted"
                    [ngModel]="countedAmount()"
                    (ngModelChange)="countedAmount.set($event)"
                    data-testid="closing-counted"
                  />
                </div>
              } @else {
                <app-denomination-counter
                  [denominations]="denominations()"
                  [(counts)]="counts"
                  testId="closing-denom"
                />
              }
              <div class="form-field">
                <label for="closing-float">{{ 'cash.closing.floatLeft' | transloco }}</label>
                <app-money-input
                  inputId="closing-float"
                  [ngModel]="floatLeft()"
                  (ngModelChange)="floatLeft.set($event)"
                  data-testid="closing-float-left"
                />
                <small class="field-hint">{{ 'cash.closing.floatLeftHint' | transloco }}</small>
              </div>
            </div>
            @if (methods().length) {
              <div class="form-stack">
                <h3>{{ 'cash.closing.otherMethods' | transloco }}</h3>
                @for (m of methods(); track m.id) {
                  <div class="form-field">
                    <label [for]="'closing-m-' + m.code">{{ m.name }}</label>
                    <app-money-input
                      [inputId]="'closing-m-' + m.code"
                      [ngModel]="methodAmounts()[m.id] ?? null"
                      (ngModelChange)="setMethod(m.id, $event)"
                      [attr.data-testid]="'closing-method-' + m.code"
                    />
                  </div>
                }
                <small class="field-hint">{{ 'cash.closing.otherHint' | transloco }}</small>
              </div>
            }
          </div>
          <div class="actions">
            <p-button
              severity="secondary"
              [outlined]="true"
              icon="pi pi-undo"
              [label]="'cash.closing.cancel' | transloco"
              [loading]="busy()"
              data-testid="closing-cancel"
              (onClick)="cancel()"
            />
            <p-button
              icon="pi pi-check"
              [label]="'cash.closing.declare' | transloco"
              [loading]="busy()"
              data-testid="closing-declare"
              (onClick)="declare()"
            />
          </div>
        }
        @case (3) {
          @if (review(); as r) {
            <dl class="review" data-testid="closing-review">
              @if (r.expected !== null) {
                <div>
                  <dt>{{ 'cash.summary.expected' | transloco }}</dt>
                  <dd data-testid="closing-expected">{{ r.expected | money }}</dd>
                </div>
              }
              <div>
                <dt>{{ 'cash.closing.counted' | transloco }}</dt>
                <dd data-testid="closing-counted-result">{{ r.counted ?? '' | money }}</dd>
              </div>
              @if (r.difference !== null) {
                <div>
                  <dt>{{ 'cash.closing.difference' | transloco }}</dt>
                  <dd
                    class="diff"
                    [class.neg]="kind() === 'shortage'"
                    [class.pos]="kind() === 'surplus'"
                    data-testid="closing-difference"
                  >
                    {{ r.difference | money }}
                    <small data-testid="closing-difference-kind">{{
                      'cash.difference.' + kind() | transloco
                    }}</small>
                  </dd>
                </div>
              }
              <div>
                <dt>{{ 'cash.closing.tolerance' | transloco }}</dt>
                <dd>{{ r.tolerance | money }}</dd>
              </div>
              @if (r.floatLeft !== null) {
                <div>
                  <dt>{{ 'cash.closing.floatLeft' | transloco }}</dt>
                  <dd>{{ r.floatLeft | money }}</dd>
                </div>
              }
            </dl>
            @if (r.methods.length) {
              <ul class="methods">
                @for (m of r.methods; track m.method_id) {
                  <li>
                    <span>{{ m.name }}</span>
                    <span>
                      @if (m.expected_amount !== null) {
                        {{ m.expected_amount | money }} /
                      }
                      {{ m.counted_amount ?? '' | money }}
                      @if (m.difference !== null && m.difference !== '0.0000') {
                        <small class="neg-or-pos">({{ m.difference | money }})</small>
                      }
                    </span>
                  </li>
                }
              </ul>
            }
            @if (r.outOfTolerance) {
              <p-message severity="warn" data-testid="closing-approval-warning">{{
                'cash.closing.needsApproval' | transloco
              }}</p-message>
            }
            <div class="form-field">
              <label for="closing-note">
                {{ 'cash.closing.note' | transloco }}
                @if (r.outOfTolerance) {
                  <span class="req">*</span>
                }
              </label>
              <textarea
                pTextarea
                id="closing-note"
                rows="2"
                maxlength="500"
                [ngModel]="note()"
                (ngModelChange)="note.set($event)"
                data-testid="closing-note"
              ></textarea>
            </div>
          } @else {
            <p-message severity="info">{{ 'cash.closing.resumeNoData' | transloco }}</p-message>
            <div class="form-field">
              <label for="closing-note">{{ 'cash.closing.note' | transloco }}</label>
              <textarea
                pTextarea
                id="closing-note"
                rows="2"
                maxlength="500"
                [ngModel]="note()"
                (ngModelChange)="note.set($event)"
                data-testid="closing-note"
              ></textarea>
            </div>
          }
          <div class="actions">
            <p-button
              severity="secondary"
              [outlined]="true"
              icon="pi pi-undo"
              [label]="'cash.closing.cancel' | transloco"
              [loading]="busy()"
              data-testid="closing-cancel"
              (onClick)="cancel()"
            />
            <p-button
              severity="secondary"
              [outlined]="true"
              icon="pi pi-pencil"
              [label]="'cash.closing.redeclare' | transloco"
              data-testid="closing-redeclare"
              (onClick)="redeclare.set(true)"
            />
            <p-button
              icon="pi pi-lock"
              severity="danger"
              [label]="'cash.closing.close' | transloco"
              [loading]="busy()"
              data-testid="closing-confirm"
              (onClick)="close()"
            />
          </div>
        }
      }
    </section>
  `,
  styles: `
    .steps {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1.25rem;
      list-style: none;
      margin: 0 0 1rem;
      padding: 0;
      color: var(--p-text-muted-color);
    }
    .steps li {
      display: flex;
      align-items: center;
      gap: 0.4rem;
    }
    .steps .num {
      display: inline-grid;
      place-items: center;
      width: 1.6rem;
      height: 1.6rem;
      border-radius: 50%;
      border: 1px solid var(--p-content-border-color);
    }
    .steps .active {
      color: var(--p-text-color);
      font-weight: 600;
    }
    .steps .active .num,
    .steps .done .num {
      background: var(--p-primary-color);
      border-color: var(--p-primary-color);
      color: var(--p-primary-contrast-color);
    }
    .grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 1.5rem;
    }
    @media (min-width: 900px) {
      .grid {
        grid-template-columns: 1fr 1fr;
      }
    }
    h3 {
      margin: 0;
      font-size: 1.05rem;
    }
    .hint {
      margin: 0;
      color: var(--p-text-muted-color);
    }
    .review {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
      gap: 1rem;
      margin: 0 0 1rem;
    }
    dt {
      color: var(--p-text-muted-color);
      font-size: 0.85rem;
    }
    dd {
      margin: 0.15rem 0 0;
      font-size: 1.15rem;
      font-variant-numeric: tabular-nums;
    }
    .diff.neg {
      color: var(--app-danger-text);
    }
    .diff.pos {
      color: var(--app-warn-text);
    }
    .diff small {
      display: block;
      font-size: 0.8rem;
    }
    .methods {
      list-style: none;
      margin: 0 0 1rem;
      padding: 0;
    }
    .methods li {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
      padding: 0.35rem 0;
      border-bottom: 1px solid var(--p-content-border-color);
    }
    .req {
      color: var(--app-danger-text);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 0.5rem;
      margin-top: 1rem;
    }
  `,
})
export class ClosingPanelComponent {
  private readonly api = inject(CashApi);
  private readonly overrides = inject(OverrideService);
  private readonly confirm = inject(ConfirmService);
  private readonly i18n = inject(TranslocoService);

  readonly session = input.required<CashSession>();
  readonly denominations = input<readonly Denomination[]>([]);
  /** Non-cash payment methods whose vouchers are declared. */
  readonly methods = input<readonly PaymentMethod[]>([]);
  /** The session state changed (closing started / cancelled / declared): the parent reloads it. */
  readonly changed = output<CashSession | null>();
  readonly closed = output<CashSession>();

  protected readonly mode = signal<'count' | 'amount'>('count');
  protected readonly counts = signal<DenominationCounts>({});
  protected readonly countedAmount = signal<string | null>(null);
  protected readonly floatLeft = signal<string | null>(null);
  protected readonly methodAmounts = signal<Record<string, string | null>>({});
  protected readonly note = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly result = signal<DeclareResult | null>(null);
  protected readonly redeclare = signal(false);

  protected readonly modes = computed(() => {
    this.i18n.getActiveLang();
    return [
      { label: this.i18n.translate('cash.open.modeCount'), value: 'count' },
      { label: this.i18n.translate('cash.open.modeAmount'), value: 'amount' },
    ];
  });

  protected readonly step = computed<1 | 2 | 3>(() => {
    const s = this.session();
    if (s.status === 'OPEN') return 1;
    if (this.redeclare()) return 2;
    return this.result() || s.declared ? 3 : 2;
  });

  protected readonly review = computed<ClosingReview | null>(() => {
    const r = this.result();
    const s = this.session();
    if (r) {
      return {
        expected: r.expected_cash,
        counted: r.counted_cash,
        difference: r.cash_difference,
        tolerance: r.tolerance,
        outOfTolerance: r.out_of_tolerance,
        floatLeft: r.float_left,
        methods: r.methods,
      };
    }
    if (!s.declared || s.counted_cash === null) return null;
    const expected = s.expected_cash ?? s.summary?.expected_cash ?? null;
    const calc =
      expected !== null ? closeDifference(expected, s.counted_cash, s.closing_tolerance) : null;
    return {
      expected,
      counted: s.counted_cash,
      difference: calc?.difference ?? s.cash_difference,
      tolerance: s.closing_tolerance,
      outOfTolerance: calc?.outOfTolerance ?? null,
      floatLeft: s.float_left,
      methods: s.method_totals.filter((m) => m.kind !== 'CASH'),
    };
  });

  protected readonly kind = computed(() => differenceKind(this.review()?.difference ?? '0'));

  constructor() {
    // A new session (or a reopened closing) starts with a clean form.
    effect(() => {
      void this.session().id;
      this.redeclare.set(false);
    });
  }

  protected setMethod(id: string, value: string | null): void {
    this.methodAmounts.update((m) => ({ ...m, [id]: value }));
  }

  protected async start(): Promise<void> {
    const ok = await this.confirm.ask({
      message: this.i18n.translate('cash.closing.startConfirm'),
      danger: true,
    });
    if (!ok) return;
    await this.guard(async () => {
      const s = await firstValueFrom(this.api.startClosing(this.session().id));
      this.result.set(null);
      this.changed.emit(s);
    });
  }

  protected async cancel(): Promise<void> {
    const ok = await this.confirm.ask({
      message: this.i18n.translate('cash.closing.cancelConfirm'),
    });
    if (!ok) return;
    await this.guard(async () => {
      const s = await firstValueFrom(this.api.cancelClosing(this.session().id));
      this.result.set(null);
      this.redeclare.set(false);
      this.changed.emit(s);
    });
  }

  protected async declare(): Promise<void> {
    const count = this.mode() === 'count';
    const lines = count ? toBreakdownLines(this.counts()) : [];
    const counted = count ? null : this.countedAmount();
    if ((count && lines.length === 0) || (!count && counted === null)) {
      this.error.set(this.i18n.translate('cash.closing.countRequired'));
      return;
    }
    const floatLeft = this.floatLeft();
    const total = count ? countTotal(this.counts()) : (counted as string);
    if (floatLeft && compareDecimals(floatLeft, total) > 0) {
      this.error.set(this.i18n.translate('cash.closing.floatTooHigh'));
      return;
    }
    const method_counts = this.methods()
      .map((m) => ({ method_id: m.id, amount: this.methodAmounts()[m.id] ?? null }))
      .filter((m): m is { method_id: string; amount: string } => m.amount !== null);
    await this.guard(async () => {
      const r = await firstValueFrom(
        this.api.declare(this.session().id, {
          counted_cash: count ? null : counted,
          breakdown: count ? lines : null,
          method_counts,
          float_left: floatLeft,
        }),
      );
      this.result.set(r);
      this.redeclare.set(false);
      this.changed.emit(null);
    });
  }

  protected async close(): Promise<void> {
    const r = this.review();
    const note = this.note().trim();
    if (r?.outOfTolerance && !note) {
      this.error.set(this.i18n.translate('apiErrors.REASON_REQUIRED'));
      return;
    }
    const id = this.session().id;
    await this.guard(async () => {
      const s = await firstValueFrom(
        this.overrides.run((token) => this.api.close(id, note || null, token), {
          permission: 'cash.difference.approve',
          context: { session_id: id, difference: r?.difference ?? null },
        }),
      );
      this.closed.emit(s);
    });
  }

  private async guard(fn: () => Promise<void>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await fn();
    } catch (e) {
      this.error.set(this.message(e));
      if (isApiError(e) && ['SESSION_NOT_OPEN', 'SESSION_NOT_CLOSING'].includes(e.code ?? '')) {
        this.changed.emit(null);
      }
    } finally {
      this.busy.set(false);
    }
  }

  private message(e: unknown): string {
    if (isApiError(e) && e.code === 'OPEN_SALES_PENDING') {
      const ids = e.extra<string[]>('sale_ids') ?? [];
      return this.i18n.translate('cash.closing.openSales', { count: ids.length });
    }
    if (isApiError(e) && e.code === 'DIFFERENCE_APPROVAL_REQUIRED') {
      return this.i18n.translate('cash.closing.needsApproval');
    }
    return apiErrorMessage(this.i18n, e);
  }
}
