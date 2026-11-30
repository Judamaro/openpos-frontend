// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { FormControl, FormGroup, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { MessageModule } from 'primeng/message';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TextareaModule } from 'primeng/textarea';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { CashSession } from '@shared/cash/cash-session.models';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { applyApiErrors } from '@shared/forms/form-error-mapper';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { MoneyInputComponent } from '@shared/ui/money-input/money-input.component';
import { SubmitAttempt } from '@shared/util/submit-attempt';
import { compareDecimals } from '@shared/util/decimal';
import { CashApi } from '../data/cash.api';
import { DenominationCounts, countTotal, toBreakdownLines } from '../data/cash-math';
import { Denomination } from '../data/models';
import { DenominationCounterComponent } from './denomination-counter.component';

/** CAJ-01: opens the session of a register with its float (direct amount or count by denominations). */
@Component({
  selector: 'app-open-session-dialog',
  imports: [
    FormsModule,
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    MessageModule,
    SelectButtonModule,
    TextareaModule,
    FieldErrorComponent,
    MoneyInputComponent,
    MoneyPipe,
    DenominationCounterComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [header]="'cash.open.title' | transloco"
      [style]="{ width: '34rem' }"
      [breakpoints]="breakpoints"
    >
      <form [formGroup]="form" (ngSubmit)="submit()" class="form-stack" novalidate>
        @if (error()) {
          <p-message severity="error" data-testid="open-error">{{ error() }}</p-message>
        }
        @if (suggestedFloat(); as s) {
          <p class="hint" data-testid="open-suggested">
            {{ 'cash.open.suggested' | transloco }}: <strong>{{ s | money }}</strong>
          </p>
        }
        <p-selectbutton
          [options]="modes()"
          optionLabel="label"
          optionValue="value"
          [ngModel]="mode()"
          [ngModelOptions]="{ standalone: true }"
          (ngModelChange)="mode.set($event)"
          [allowEmpty]="false"
          [ariaLabel]="'cash.open.mode' | transloco"
        />
        @if (mode() === 'amount') {
          <div class="form-field">
            <label for="open-float">{{ 'cash.open.float' | transloco }}</label>
            <app-money-input
              inputId="open-float"
              formControlName="amount"
              data-testid="open-float"
            />
            <app-field-error [control]="form.controls.amount" />
          </div>
        } @else {
          <app-denomination-counter
            [denominations]="denominations()"
            [(counts)]="counts"
            testId="open-denom"
          />
        }
        @if (needsNote()) {
          <div class="form-field">
            <label for="open-note">{{ 'cash.open.note' | transloco }}</label>
            <textarea
              pTextarea
              id="open-note"
              rows="2"
              maxlength="500"
              formControlName="note"
              data-testid="open-note"
            ></textarea>
            <small class="field-hint">{{ 'cash.open.noteHint' | transloco }}</small>
            <app-field-error [control]="form.controls.note" />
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
            icon="pi pi-lock-open"
            [label]="'cash.open.submit' | transloco"
            [loading]="busy()"
            data-testid="open-submit"
          />
        </div>
      </form>
    </p-dialog>
  `,
  styles: `
    .hint {
      margin: 0;
      color: var(--p-text-muted-color);
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class OpenSessionDialogComponent {
  private readonly api = inject(CashApi);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  readonly registerId = input.required<string>();
  readonly suggestedFloat = input<string | null>(null);
  readonly denominations = input<readonly Denomination[]>([]);
  readonly opened = output<CashSession>();
  /** The register already has a session (SESSION_ALREADY_OPEN): the parent reloads it. */
  readonly alreadyOpen = output<void>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly mode = signal<'amount' | 'count'>('amount');
  protected readonly counts = signal<DenominationCounts>({});
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  private readonly amountValue = signal<string | null>(null);
  private readonly attempt = new SubmitAttempt();

  protected readonly form = new FormGroup({
    amount: new FormControl<string | null>(null),
    note: new FormControl('', { nonNullable: true }),
  });

  protected readonly modes = computed(() => {
    this.i18n.getActiveLang();
    return [
      { label: this.i18n.translate('cash.open.modeAmount'), value: 'amount' },
      { label: this.i18n.translate('cash.open.modeCount'), value: 'count' },
    ];
  });

  /** The float to open with: the typed amount or the count total. */
  protected readonly floatValue = computed(() =>
    this.mode() === 'count' ? countTotal(this.counts()) : this.amountValue(),
  );
  /** A note is useful (and required by the backend beyond its threshold) when the float differs from the suggestion. */
  protected readonly needsNote = computed(() => {
    const s = this.suggestedFloat();
    const f = this.floatValue();
    return !!s && !!f && compareDecimals(f, s) !== 0;
  });

  constructor() {
    this.form.controls.amount.valueChanges.subscribe((v) => {
      this.amountValue.set(v);
      this.attempt.reset();
    });
    this.form.controls.note.valueChanges.subscribe(() => this.attempt.reset());
    effect(() => {
      this.counts();
      this.mode();
      this.attempt.reset();
    });
    effect(() => {
      if (this.visible()) {
        const s = this.suggestedFloat();
        if (s && !this.form.controls.amount.value) this.form.controls.amount.setValue(s);
      }
    });
  }

  protected async submit(): Promise<void> {
    if (this.busy()) return;
    const count = this.mode() === 'count';
    const lines = count ? toBreakdownLines(this.counts()) : [];
    const amount = count ? null : this.form.controls.amount.value;
    if ((count && lines.length === 0) || (!count && amount === null)) {
      this.form.controls.amount.markAsTouched();
      this.error.set(this.i18n.translate('cash.open.floatRequired'));
      return;
    }
    const { id, key } = this.attempt.get();
    this.busy.set(true);
    this.error.set(null);
    try {
      const session = await firstValueFrom(
        this.api.openSession(
          {
            id,
            register_id: this.registerId(),
            opening_float: amount,
            opening_breakdown: count ? lines : null,
            note: this.form.controls.note.value.trim() || null,
          },
          key,
        ),
      );
      this.attempt.reset();
      this.visible.set(false);
      this.opened.emit(session);
    } catch (e) {
      this.attempt.failed(e);
      if (isApiError(e) && e.code === 'SESSION_ALREADY_OPEN') {
        this.visible.set(false);
        this.alreadyOpen.emit();
        return;
      }
      if (isApiError(e)) applyApiErrors(this.form, e);
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.busy.set(false);
    }
  }
}
