// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { FluidModule } from 'primeng/fluid';
import { InputNumberModule } from 'primeng/inputnumber';
import { MessageModule } from 'primeng/message';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { applyApiErrors } from '@shared/forms/form-error-mapper';
import { SalesSettings, SalesSettingsRequest } from '@shared/sales/sale.models';
import { SalesApi } from '@shared/sales/sales.api';
import { toFixedDecimal } from '@shared/util/decimal';

/**
 * PAG-03 RN-7: the layaway rules (`GET/PATCH /settings/sales`, `settings.payments.manage`, audited). The minimum
 * deposit goes from 0 up to, not including, 100 % (a deposit of 100 % is a normal sale) with two decimals; the days a
 * layaway lasts when the cashier gives no expiry go from 1 to 365.
 */
@Component({
  selector: 'app-layaway-settings',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    FluidModule,
    InputNumberModule,
    MessageModule,
    FieldErrorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-fluid>
      <form
        [formGroup]="form"
        (ngSubmit)="save()"
        class="panel form-stack"
        novalidate
        data-testid="layaway-settings"
      >
        <h2>{{ 'admin.layaway.title' | transloco }}</h2>
        <p class="field-hint">{{ 'admin.layaway.subtitle' | transloco }}</p>
        @if (error()) {
          <p-message severity="error" data-testid="layaway-settings-error">{{ error() }}</p-message>
        }
        <div class="form-grid">
          <div class="form-field">
            <label for="ls-percent">{{ 'admin.layaway.minDeposit' | transloco }}</label>
            <p-inputnumber
              inputId="ls-percent"
              formControlName="layaway_min_deposit_percent"
              [min]="0"
              [max]="99.99"
              [minFractionDigits]="0"
              [maxFractionDigits]="2"
              suffix=" %"
              data-testid="layaway-settings-percent"
            />
            <small class="field-hint">{{ 'admin.layaway.minDepositHint' | transloco }}</small>
            <app-field-error [control]="form.controls.layaway_min_deposit_percent" />
          </div>
          <div class="form-field">
            <label for="ls-days">{{ 'admin.layaway.days' | transloco }}</label>
            <p-inputnumber
              inputId="ls-days"
              formControlName="layaway_days"
              [min]="1"
              [max]="365"
              [useGrouping]="false"
              data-testid="layaway-settings-days"
            />
            <small class="field-hint">{{ 'admin.layaway.daysHint' | transloco }}</small>
            <app-field-error [control]="form.controls.layaway_days" />
          </div>
        </div>
        <div class="actions">
          <p-button
            type="submit"
            [label]="'common.save' | transloco"
            [loading]="busy()"
            [disabled]="form.pristine || !loaded()"
            data-testid="layaway-settings-save"
          />
        </div>
      </form>
    </p-fluid>
  `,
  styles: `
    h2 {
      margin: 0;
      font-size: 1.1rem;
    }
    p {
      margin: 0;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
    }
  `,
})
export class LayawaySettingsComponent implements OnInit {
  private readonly api = inject(SalesApi);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  protected readonly busy = signal(false);
  protected readonly loaded = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = new FormGroup({
    layaway_min_deposit_percent: new FormControl<number | null>(20, {
      validators: [Validators.required, Validators.min(0), Validators.max(99.99)],
    }),
    layaway_days: new FormControl<number | null>(30, {
      validators: [Validators.required, Validators.min(1), Validators.max(365)],
    }),
  });

  ngOnInit(): void {
    void this.load();
  }

  /** The controls stay disabled while a request is in flight, so its answer never overwrites a newer edit. */
  private async load(): Promise<void> {
    this.form.disable();
    try {
      this.apply(await firstValueFrom(this.api.settings()));
      this.loaded.set(true);
      this.form.enable();
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    }
  }

  private apply(s: SalesSettings): void {
    this.form.reset({
      layaway_min_deposit_percent: Number(s.layaway_min_deposit_percent),
      layaway_days: s.layaway_days,
    });
  }

  protected async save(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    const { layaway_min_deposit_percent: p, layaway_days: d } = this.form.controls;
    const percent = toFixedDecimal(String(p.value ?? ''), 2);
    if (!percent || d.value === null) return;
    // Only the rules that were changed are sent: the server keeps the others as they are now.
    const body: SalesSettingsRequest = {
      ...(p.dirty ? { layaway_min_deposit_percent: percent } : {}),
      ...(d.dirty ? { layaway_days: d.value } : {}),
    };
    this.busy.set(true);
    this.error.set(null);
    this.form.disable();
    try {
      const saved = await firstValueFrom(this.api.saveSettings(body));
      this.form.enable();
      this.apply(saved);
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('admin.common.saved'),
        life: 3000,
      });
    } catch (e) {
      // Enabled first: enabling re-runs the validators, which would wipe the server errors mapped below.
      this.form.enable();
      // Field errors stay on their controls; anything else (or nothing mapped) is shown as a message.
      const r = isApiError(e) ? applyApiErrors(this.form, e) : null;
      if (!r || r.mapped.length === 0 || r.unmapped.length > 0) {
        this.error.set(apiErrorMessage(this.i18n, e));
      }
    } finally {
      this.busy.set(false);
    }
  }
}
