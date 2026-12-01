// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { FluidModule } from 'primeng/fluid';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { applyApiErrors } from '@shared/forms/form-error-mapper';
import { BackupsApi } from '../data/backups.api';
import { BackupSettings } from '../data/platform.models';

const int = (value: number, min: number, max: number) =>
  new FormControl<number>(value, {
    nonNullable: true,
    validators: [Validators.required, Validators.min(min), Validators.max(max)],
  });

/** SEG-02: schedule (hour in business time), retention, destination folder and test-restore flag. */
@Component({
  selector: 'app-backup-settings',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    FluidModule,
    InputNumberModule,
    InputTextModule,
    MessageModule,
    ToggleSwitchModule,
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
        data-testid="backup-settings"
      >
        <h2>{{ 'admin.backups.settings.title' | transloco }}</h2>
        @if (error()) {
          <p-message severity="error" data-testid="backup-settings-error">{{ error() }}</p-message>
        }
        <div class="form-grid">
          <div class="form-field">
            <label for="bs-hour">{{ 'admin.backups.settings.hour' | transloco }}</label>
            <p-inputnumber
              inputId="bs-hour"
              formControlName="schedule_hour"
              [min]="0"
              [max]="23"
              [useGrouping]="false"
              suffix=":00"
            />
            <small class="field-hint">{{ 'admin.backups.settings.hourHint' | transloco }}</small>
            <app-field-error [control]="form.controls.schedule_hour" />
          </div>
          <div class="form-field">
            <label for="bs-dest">{{ 'admin.backups.settings.destination' | transloco }}</label>
            <input
              pInputText
              id="bs-dest"
              formControlName="destination_path"
              maxlength="500"
              autocomplete="off"
            />
            <small class="field-hint">{{
              'admin.backups.settings.destinationHint' | transloco
            }}</small>
            <app-field-error [control]="form.controls.destination_path" />
          </div>
          <div class="form-field">
            <label for="bs-daily">{{ 'admin.backups.settings.daily' | transloco }}</label>
            <p-inputnumber
              inputId="bs-daily"
              formControlName="retention_daily"
              [min]="1"
              [max]="3650"
              [useGrouping]="false"
            />
            <app-field-error [control]="form.controls.retention_daily" />
          </div>
          <div class="form-field">
            <label for="bs-weekly">{{ 'admin.backups.settings.weekly' | transloco }}</label>
            <p-inputnumber
              inputId="bs-weekly"
              formControlName="retention_weekly"
              [min]="0"
              [max]="3650"
              [useGrouping]="false"
            />
            <app-field-error [control]="form.controls.retention_weekly" />
          </div>
          <div class="form-field">
            <label for="bs-monthly">{{ 'admin.backups.settings.monthly' | transloco }}</label>
            <p-inputnumber
              inputId="bs-monthly"
              formControlName="retention_monthly"
              [min]="0"
              [max]="3650"
              [useGrouping]="false"
            />
            <app-field-error [control]="form.controls.retention_monthly" />
          </div>
        </div>
        <div class="switch-row">
          <p-toggleswitch inputId="bs-test" formControlName="test_restore_enabled" />
          <label for="bs-test">{{ 'admin.backups.settings.testRestore' | transloco }}</label>
        </div>
        <div class="actions">
          <p-button
            type="submit"
            [label]="'common.save' | transloco"
            [loading]="busy()"
            [disabled]="form.pristine"
            data-testid="backup-settings-save"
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
    .switch-row {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
    }
  `,
})
export class BackupSettingsComponent implements OnInit {
  private readonly api = inject(BackupsApi);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  private version = 0;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = new FormGroup({
    schedule_hour: int(3, 0, 23),
    retention_daily: int(7, 1, 3650),
    retention_weekly: int(4, 0, 3650),
    retention_monthly: int(12, 0, 3650),
    destination_path: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(500)],
    }),
    test_restore_enabled: new FormControl(false, { nonNullable: true }),
  });

  ngOnInit(): void {
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      this.apply(await firstValueFrom(this.api.settings()));
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    }
  }

  private apply(s: BackupSettings): void {
    this.version = s.version;
    this.form.reset({
      schedule_hour: s.schedule_hour,
      retention_daily: s.retention_daily,
      retention_weekly: s.retention_weekly,
      retention_monthly: s.retention_monthly,
      destination_path: s.destination_path ?? '',
      test_restore_enabled: s.test_restore_enabled,
    });
  }

  protected async save(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const v = this.form.getRawValue();
      this.apply(
        await firstValueFrom(
          this.api.saveSettings(
            { ...v, destination_path: v.destination_path.trim() },
            this.version,
          ),
        ),
      );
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
