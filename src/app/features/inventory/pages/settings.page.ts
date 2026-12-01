// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { FluidModule } from 'primeng/fluid';
import { MessageModule } from 'primeng/message';
import { firstValueFrom } from 'rxjs';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { MoneyInputComponent } from '@shared/ui/money-input/money-input.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { parseDecimal } from '@shared/util/decimal';
import { InventoryApi } from '../data/inventory.api';
import { InventorySettings } from '../data/models';

/** INV-01 RN-7: value above which posting an adjustment needs supervisor approval. */
@Component({
  selector: 'app-inventory-settings-page',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    FluidModule,
    MessageModule,
    FieldErrorComponent,
    MoneyInputComponent,
    PageHeaderComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'inventory.settings.title' | transloco"
      [subtitle]="'inventory.settings.subtitle' | transloco"
    />
    @if (error()) {
      <p-message severity="error" data-testid="settings-error">{{ error() }}</p-message>
    }
    <p-fluid>
      <form [formGroup]="form" class="panel form-stack" (ngSubmit)="save()" novalidate>
        <div class="form-field">
          <label for="set-threshold">{{
            'inventory.settings.approvalThreshold' | transloco
          }}</label>
          <app-money-input inputId="set-threshold" formControlName="threshold" />
          <small class="field-hint">{{ 'inventory.settings.approvalHint' | transloco }}</small>
          <app-field-error [control]="form.controls.threshold" />
        </div>
        <div>
          <p-button
            type="submit"
            [label]="'common.save' | transloco"
            [loading]="busy()"
            data-testid="settings-save"
          />
        </div>
      </form>
    </p-fluid>
  `,
  styles: `
    form {
      max-width: 32rem;
    }
  `,
})
export class InventorySettingsPage implements OnInit {
  private readonly api = inject(InventoryApi);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  private settings: InventorySettings | null = null;

  protected readonly form = new FormGroup({
    threshold: new FormControl<string | null>(null, {
      validators: [
        Validators.required,
        (c) => {
          const n = parseDecimal(c.value as string | null);
          return n && n.gte(0) ? null : { invalid: true };
        },
      ],
    }),
  });

  ngOnInit(): void {
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      this.settings = await firstValueFrom(this.api.settings());
      this.form.reset({ threshold: this.settings.adjustment_approval_threshold });
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    }
  }

  protected async save(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy() || !this.settings) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      // Version 0 while nothing is stored.
      this.settings = await firstValueFrom(
        this.api.updateSettings(
          this.form.controls.threshold.value as string,
          this.settings.version ?? 0,
        ),
      );
      this.form.reset({ threshold: this.settings.adjustment_approval_threshold });
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('admin.common.saved'),
        life: 3000,
      });
    } catch (e) {
      if (isVersionConflict(e)) {
        this.error.set(this.i18n.translate('admin.common.stale'));
        await this.load();
      } else this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.busy.set(false);
    }
  }
}
