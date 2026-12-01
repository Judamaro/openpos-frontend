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
import { SelectModule } from 'primeng/select';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TextareaModule } from 'primeng/textarea';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { OverrideService } from '@core/override/override.service';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { applyApiErrors } from '@shared/forms/form-error-mapper';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { MoneyInputComponent } from '@shared/ui/money-input/money-input.component';
import { compareDecimals } from '@shared/util/decimal';
import { SubmitAttempt } from '@shared/util/submit-attempt';
import { CashApi } from '../data/cash.api';
import { MOVEMENT_REASONS, reasonsFor } from '../data/movement-reasons';
import { CashMovement, MovementType } from '../data/models';

/**
 * CAJ-04: cash in (deposit) or cash out (withdrawal) with a reason from the catalog. The note is required when the
 * reason says so. Above the register's withdrawal threshold the API answers 403 CASH_MOVEMENT_APPROVAL_REQUIRED:
 * a supervisor override is requested and the call is retried with the SAME Idempotency-Key.
 */
@Component({
  selector: 'app-movement-dialog',
  imports: [
    FormsModule,
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    MessageModule,
    SelectModule,
    SelectButtonModule,
    TextareaModule,
    FieldErrorComponent,
    MoneyInputComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [header]="'cash.movements.new' | transloco"
      [style]="{ width: '30rem' }"
      [breakpoints]="breakpoints"
    >
      <form [formGroup]="form" (ngSubmit)="submit()" class="form-stack" novalidate>
        @if (error()) {
          <p-message severity="error" data-testid="movement-error">{{ error() }}</p-message>
        }
        <p-selectbutton
          [options]="types()"
          optionLabel="label"
          optionValue="value"
          formControlName="type"
          [allowEmpty]="false"
          [ariaLabel]="'cash.movements.type' | transloco"
          data-testid="movement-type"
        />
        <div class="form-field">
          <label for="mv-reason">{{ 'cash.movements.reason' | transloco }}</label>
          <p-select
            inputId="mv-reason"
            [options]="reasonOptions()"
            optionLabel="label"
            optionValue="code"
            formControlName="reason_code"
            appendTo="body"
            [placeholder]="'cash.movements.reasonPlaceholder' | transloco"
            data-testid="movement-reason"
          />
          <app-field-error [control]="form.controls.reason_code" />
        </div>
        <div class="form-field">
          <label for="mv-amount">{{ 'cash.movements.amount' | transloco }}</label>
          <app-money-input
            inputId="mv-amount"
            formControlName="amount"
            data-testid="movement-amount"
          />
          <app-field-error [control]="form.controls.amount" />
        </div>
        <div class="form-field">
          <label for="mv-note">
            {{ 'cash.movements.note' | transloco }}
            @if (noteRequired()) {
              <span class="req" data-testid="movement-note-required">*</span>
            }
          </label>
          <textarea
            pTextarea
            id="mv-note"
            rows="2"
            maxlength="500"
            formControlName="note"
            data-testid="movement-note"
          ></textarea>
          <app-field-error [control]="form.controls.note" />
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
            [label]="'cash.movements.save' | transloco"
            [loading]="busy()"
            data-testid="movement-submit"
          />
        </div>
      </form>
    </p-dialog>
  `,
  styles: `
    .req {
      color: var(--app-danger-text);
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class MovementDialogComponent {
  private readonly api = inject(CashApi);
  private readonly overrides = inject(OverrideService);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  readonly sessionId = input.required<string>();
  /** Preselected direction when the dialog opens. */
  readonly initialType = input<MovementType>('OUT');
  readonly recorded = output<CashMovement>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  private readonly attempt = new SubmitAttempt();
  private readonly type = signal<MovementType>('OUT');
  private readonly reason = signal<string | null>(null);

  protected readonly form = new FormGroup({
    type: new FormControl<MovementType>('OUT', { nonNullable: true }),
    reason_code: new FormControl<string | null>(null),
    amount: new FormControl<string | null>(null),
    note: new FormControl('', { nonNullable: true }),
  });

  protected readonly types = computed(() => {
    this.i18n.getActiveLang();
    return [
      { label: this.i18n.translate('cash.movements.OUT'), value: 'OUT' },
      { label: this.i18n.translate('cash.movements.IN'), value: 'IN' },
    ];
  });
  protected readonly reasonOptions = computed(() => {
    this.i18n.getActiveLang();
    return reasonsFor(this.type()).map((r) => ({
      code: r.code,
      label: this.i18n.translate(`cash.reasons.${r.code}`),
    }));
  });
  protected readonly noteRequired = computed(
    () => MOVEMENT_REASONS.find((r) => r.code === this.reason())?.requiresNote ?? false,
  );

  constructor() {
    this.form.controls.type.valueChanges.subscribe((t) => {
      this.type.set(t);
      const current = this.form.controls.reason_code.value;
      if (current && !reasonsFor(t).some((r) => r.code === current)) {
        this.form.controls.reason_code.setValue(null);
      }
    });
    this.form.controls.reason_code.valueChanges.subscribe((r) => this.reason.set(r));
    this.form.valueChanges.subscribe(() => this.attempt.reset());
    effect(() => {
      if (this.visible()) {
        this.form.reset({ type: this.initialType(), reason_code: null, amount: null, note: '' });
        this.type.set(this.initialType());
        this.reason.set(null);
        this.error.set(null);
        this.attempt.reset();
      }
    });
  }

  protected async submit(): Promise<void> {
    if (this.busy()) return;
    const v = this.form.getRawValue();
    const f = this.form.controls;
    f.reason_code.setErrors(v.reason_code ? null : { required: true });
    f.amount.setErrors(v.amount && compareDecimals(v.amount, '0') > 0 ? null : { required: true });
    f.note.setErrors(this.noteRequired() && !v.note.trim() ? { required: true } : null);
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const { id, key } = this.attempt.get();
    const body = {
      id,
      type: v.type,
      amount: v.amount as string,
      reason_code: v.reason_code as string,
      note: v.note.trim() || null,
    };
    this.busy.set(true);
    this.error.set(null);
    try {
      const m = await firstValueFrom(
        this.overrides.run((token) => this.api.recordMovement(this.sessionId(), body, key, token), {
          permission: 'cash.movement.approve',
          context: { session_id: this.sessionId(), amount: body.amount },
        }),
      );
      this.attempt.reset();
      this.visible.set(false);
      this.recorded.emit(m);
    } catch (e) {
      this.attempt.failed(e);
      if (isApiError(e)) applyApiErrors(this.form, e);
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.busy.set(false);
    }
  }
}
