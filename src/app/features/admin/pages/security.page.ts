// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { FluidModule } from 'primeng/fluid';
import { InputNumberModule } from 'primeng/inputnumber';
import { MessageModule } from 'primeng/message';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { applyApiErrors } from '@shared/forms/form-error-mapper';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { SecuritySettings } from '../data/models';
import { SecurityApi } from '../data/security.api';

const num = (min: number, max: number) =>
  new FormControl<number>(min, {
    nonNullable: true,
    validators: [Validators.required, Validators.min(min), Validators.max(max)],
  });

/** SEG-03: password and lockout policy. */
@Component({
  selector: 'app-security-page',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    FluidModule,
    InputNumberModule,
    MessageModule,
    ToggleSwitchModule,
    FieldErrorComponent,
    PageHeaderComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'admin.security.title' | transloco"
      [subtitle]="'admin.security.subtitle' | transloco"
    />
    <p-fluid>
      <form [formGroup]="form" (ngSubmit)="save()" class="panel form-stack" novalidate>
        @if (error()) {
          <p-message severity="error" data-testid="security-error">{{ error() }}</p-message>
        }
        <div class="form-grid">
          <div class="form-field">
            <label for="sec-min">{{ 'admin.security.minLength' | transloco }}</label>
            <p-inputnumber
              inputId="sec-min"
              formControlName="min_length"
              [min]="8"
              [max]="128"
              [useGrouping]="false"
            />
            <small class="field-hint">{{ 'admin.security.minLengthHint' | transloco }}</small>
            <app-field-error [control]="form.controls.min_length" />
          </div>
          <div class="form-field">
            <label for="sec-thr">{{ 'admin.security.lockoutThreshold' | transloco }}</label>
            <p-inputnumber
              inputId="sec-thr"
              formControlName="lockout_threshold"
              [min]="1"
              [max]="100"
              [useGrouping]="false"
            />
            <app-field-error [control]="form.controls.lockout_threshold" />
          </div>
          <div class="form-field">
            <label for="sec-win">{{ 'admin.security.lockoutWindow' | transloco }}</label>
            <p-inputnumber
              inputId="sec-win"
              formControlName="lockout_window_minutes"
              [min]="1"
              [max]="1440"
              [useGrouping]="false"
              suffix=" min"
            />
            <app-field-error [control]="form.controls.lockout_window_minutes" />
          </div>
          <div class="form-field">
            <label for="sec-dur">{{ 'admin.security.lockoutDuration' | transloco }}</label>
            <p-inputnumber
              inputId="sec-dur"
              formControlName="lockout_duration_minutes"
              [min]="1"
              [max]="1440"
              [useGrouping]="false"
              suffix=" min"
            />
            <app-field-error [control]="form.controls.lockout_duration_minutes" />
          </div>
        </div>
        <div class="switch-row">
          <p-toggleswitch inputId="sec-2fa" formControlName="require_2fa_for_admins" />
          <label for="sec-2fa">
            {{ 'admin.security.require2fa' | transloco }}
            <small class="field-hint">{{ 'admin.security.require2faHint' | transloco }}</small>
          </label>
        </div>
        <div class="actions">
          <p-button
            type="submit"
            [label]="'common.save' | transloco"
            [loading]="busy()"
            [disabled]="form.pristine"
            data-testid="security-save"
          />
        </div>
      </form>
    </p-fluid>
  `,
  styles: `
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
    }
  `,
})
export class SecurityPage implements OnInit {
  private readonly api = inject(SecurityApi);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  private version = 0;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = new FormGroup({
    min_length: num(8, 128),
    lockout_threshold: num(1, 100),
    lockout_window_minutes: num(1, 1440),
    lockout_duration_minutes: num(1, 1440),
    require_2fa_for_admins: new FormControl(false, { nonNullable: true }),
  });

  ngOnInit(): void {
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      this.set(await firstValueFrom(this.api.get()));
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    }
  }

  private set(s: SecuritySettings): void {
    this.version = s.version;
    const { version: _v, ...values } = s;
    this.form.reset(values);
  }

  protected async save(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      this.set(await firstValueFrom(this.api.save(this.form.getRawValue(), this.version)));
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('admin.common.saved'),
        life: 3000,
      });
    } catch (e) {
      if (isVersionConflict(e)) {
        await this.load();
        this.error.set(this.i18n.translate('admin.common.stale'));
      } else {
        const unmapped = isApiError(e) ? applyApiErrors(this.form, e).unmapped.length : 1;
        if (unmapped) this.error.set(apiErrorMessage(this.i18n, e));
      }
    } finally {
      this.busy.set(false);
    }
  }
}
