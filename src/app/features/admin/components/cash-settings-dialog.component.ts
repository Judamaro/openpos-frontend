// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  model,
  signal,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { FluidModule } from 'primeng/fluid';
import { MessageModule } from 'primeng/message';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { applyApiErrors } from '@shared/forms/form-error-mapper';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { MoneyInputComponent } from '@shared/ui/money-input/money-input.component';
import { BranchesApi } from '../data/branches.api';
import { Register, RegisterCashSettings } from '../data/models';

/** Cash settings of a register (CFG-04): shared session, blind close and thresholds. PUT with If-Match (0 if none stored). */
@Component({
  selector: 'app-cash-settings-dialog',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    FluidModule,
    MessageModule,
    ToggleSwitchModule,
    FieldErrorComponent,
    MoneyInputComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [header]="'admin.branches.cash.title' | transloco"
      [style]="{ width: '36rem' }"
      [breakpoints]="breakpoints"
    >
      @if (register(); as r) {
        <p class="for">
          {{ r.name }} <code>{{ r.code }}</code>
        </p>
      }
      <p-fluid>
        <form [formGroup]="form" (ngSubmit)="save()" class="form-stack" novalidate>
          @if (error()) {
            <p-message severity="error" data-testid="cash-settings-error">{{ error() }}</p-message>
          }
          <div class="switch-row">
            <p-toggleswitch inputId="cs-shared" formControlName="allow_shared_session" />
            <label for="cs-shared">
              {{ 'admin.branches.cash.allowShared' | transloco }}
              <small class="field-hint">{{
                'admin.branches.cash.allowSharedHint' | transloco
              }}</small>
            </label>
          </div>
          @if (!form.controls.allow_shared_session.value) {
            <p-message severity="warn" data-testid="shared-session-warning">{{
              'admin.branches.cash.sharedWarning' | transloco
            }}</p-message>
          }
          <div class="switch-row">
            <p-toggleswitch inputId="cs-blind" formControlName="blind_close" />
            <label for="cs-blind">
              {{ 'admin.branches.cash.blindClose' | transloco }}
              <small class="field-hint">{{
                'admin.branches.cash.blindCloseHint' | transloco
              }}</small>
            </label>
          </div>
          <div class="form-field">
            <label for="cs-open">{{ 'admin.branches.cash.openingThreshold' | transloco }}</label>
            <app-money-input inputId="cs-open" formControlName="opening_difference_threshold" />
            <app-field-error [control]="form.controls.opening_difference_threshold" />
          </div>
          <div class="form-field">
            <label for="cs-tol">{{ 'admin.branches.cash.closingTolerance' | transloco }}</label>
            <app-money-input inputId="cs-tol" formControlName="closing_tolerance" />
            <app-field-error [control]="form.controls.closing_tolerance" />
          </div>
          <div class="form-field">
            <label for="cs-wd">{{ 'admin.branches.cash.withdrawalThreshold' | transloco }}</label>
            <app-money-input inputId="cs-wd" formControlName="withdrawal_approval_threshold" />
            <small class="field-hint">{{ 'admin.branches.cash.withdrawalHint' | transloco }}</small>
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
              [loading]="busy()"
              [disabled]="loading()"
              data-testid="cash-settings-save"
            />
          </div>
        </form>
      </p-fluid>
    </p-dialog>
  `,
  styles: `
    .for {
      margin-top: 0;
      color: var(--p-text-muted-color);
    }
    .switch-row {
      display: flex;
      align-items: flex-start;
      gap: 0.75rem;
    }
    .switch-row label {
      display: flex;
      flex-direction: column;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class CashSettingsDialogComponent {
  private readonly api = inject(BranchesApi);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  readonly register = input<Register | null>(null);

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly busy = signal(false);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  private settings: RegisterCashSettings | null = null;

  protected readonly form = new FormGroup({
    allow_shared_session: new FormControl(false, { nonNullable: true }),
    blind_close: new FormControl(true, { nonNullable: true }),
    opening_difference_threshold: new FormControl<string | null>('0.0000', Validators.required),
    closing_tolerance: new FormControl<string | null>('0.0000', Validators.required),
    withdrawal_approval_threshold: new FormControl<string | null>(null),
  });

  constructor() {
    effect(() => {
      if (this.visible() && this.register()) void this.load();
    });
  }

  private async load(): Promise<void> {
    const r = this.register();
    if (!r) return;
    this.loading.set(true);
    this.error.set(null);
    try {
      this.settings = await firstValueFrom(this.api.cashSettings(r.id));
      const { register_id: _id, version: _v, ...values } = this.settings;
      this.form.reset(values);
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.loading.set(false);
    }
  }

  protected async save(): Promise<void> {
    const r = this.register();
    if (!r || !this.settings || this.busy()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(
        this.api.saveCashSettings(
          r.id,
          {
            allow_shared_session: v.allow_shared_session,
            blind_close: v.blind_close,
            opening_difference_threshold: v.opening_difference_threshold ?? '0.0000',
            closing_tolerance: v.closing_tolerance ?? '0.0000',
            // Patchable<decimal?> without [MoneyString] on the backend: it must travel as a JSON number.
            withdrawal_approval_threshold:
              v.withdrawal_approval_threshold === null || v.withdrawal_approval_threshold === ''
                ? null
                : Number(v.withdrawal_approval_threshold),
          },
          this.settings.version ?? 0,
        ),
      );
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('admin.common.saved'),
        life: 3000,
      });
      this.visible.set(false);
    } catch (e) {
      if (isVersionConflict(e)) {
        await this.load();
        this.error.set(this.i18n.translate('admin.common.stale'));
      } else {
        if (isApiError(e)) applyApiErrors(this.form, e);
        this.error.set(apiErrorMessage(this.i18n, e));
      }
    } finally {
      this.busy.set(false);
    }
  }
}
