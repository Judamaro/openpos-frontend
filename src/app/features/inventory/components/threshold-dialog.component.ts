// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { AbstractControl, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { FluidModule } from 'primeng/fluid';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { firstValueFrom } from 'rxjs';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { QTY_DECIMALS, fromBig, parseDecimal } from '@shared/util/decimal';
import { InventoryApi } from '../data/inventory.api';
import { StockLevel } from '../data/models';

/** Validator: empty or a non-negative quantity with at most 3 decimals. */
export function thresholdValidator(control: AbstractControl): { threshold: true } | null {
  const raw = String(control.value ?? '').trim();
  if (!raw) return null;
  const n = parseDecimal(raw);
  return n && n.gte(0) && n.round(QTY_DECIMALS).eq(n) ? null : { threshold: true };
}

/** Normalised request value: `null` (clear the override) or a 3-decimals string. */
export function thresholdValue(raw: string): string | null {
  const n = parseDecimal(raw);
  return n ? fromBig(n, QTY_DECIMALS) : null;
}

/** INV-03: branch threshold override (PATCH with the stock level version). Empty = use the product default. */
@Component({
  selector: 'app-threshold-dialog',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    FluidModule,
    InputTextModule,
    MessageModule,
    FieldErrorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [header]="'inventory.threshold.title' | transloco"
      [style]="{ width: '28rem' }"
      [breakpoints]="breakpoints"
    >
      <p-fluid>
        <form [formGroup]="form" (ngSubmit)="submit()" class="form-stack" novalidate>
          @if (error()) {
            <p-message severity="error" data-testid="threshold-error">{{ error() }}</p-message>
          }
          @if (level(); as l) {
            <p>
              <code>{{ l.sku }}</code> {{ l.display_name }}
            </p>
          }
          <div class="form-field">
            <label for="thr-value">{{ 'inventory.threshold.value' | transloco }}</label>
            <input
              pInputText
              id="thr-value"
              inputmode="decimal"
              formControlName="value"
              [placeholder]="'inventory.threshold.useDefault' | transloco"
              data-testid="threshold-input"
            />
            <small class="field-hint">{{ 'inventory.threshold.hint' | transloco }}</small>
            <app-field-error [control]="form.controls.value" />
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
              data-testid="threshold-save"
            />
          </div>
        </form>
      </p-fluid>
    </p-dialog>
  `,
  styles: `
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class ThresholdDialogComponent {
  private readonly api = inject(InventoryApi);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  readonly level = input<StockLevel | null>(null);
  readonly saved = output<StockLevel>();
  readonly stale = output<void>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = new FormGroup({
    value: new FormControl('', { nonNullable: true, validators: [thresholdValidator] }),
  });

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      this.error.set(null);
      this.form.reset({ value: this.level()?.threshold_override ?? '' });
    });
  }

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    const l = this.level();
    if (!l || this.form.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const updated = await firstValueFrom(
        this.api.setThreshold(
          l.variant_id,
          l.branch_id,
          thresholdValue(this.form.controls.value.value),
          l.version,
        ),
      );
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('admin.common.saved'),
        life: 3000,
      });
      this.saved.emit(updated);
      this.visible.set(false);
    } catch (e) {
      this.error.set(
        isVersionConflict(e)
          ? this.i18n.translate('admin.common.stale')
          : apiErrorMessage(this.i18n, e),
      );
      if (isVersionConflict(e)) this.stale.emit();
    } finally {
      this.busy.set(false);
    }
  }
}
