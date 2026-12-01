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
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { FluidModule } from 'primeng/fluid';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { firstValueFrom } from 'rxjs';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { TaxRate, TaxRateType, TaxStatus, UpdateTaxRateRequest } from '../data/models';
import { mapSaveError } from '../data/save-error';
import { TaxesApi } from '../data/taxes.api';
import { toRateString, trimRate } from '../data/tax-format';

function rateValidator(c: AbstractControl): ValidationErrors | null {
  const raw = String(c.value ?? '').trim();
  if (!raw) return { required: true };
  const rate = toRateString(raw);
  if (rate === null) return { pattern: true };
  if (
    (c.parent?.get('type')?.value as TaxRateType | undefined) !== 'FIXED_PER_UNIT' &&
    Number(rate) > 100
  )
    return { invalid: true };
  return null;
}

/** Create / edit a tax rate (CFG-05). */
@Component({
  selector: 'app-tax-rate-dialog',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    FluidModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    ToggleSwitchModule,
    FieldErrorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [header]="(rate() ? 'catalog.taxes.rates.edit' : 'catalog.taxes.rates.create') | transloco"
      [style]="{ width: '36rem' }"
      [breakpoints]="breakpoints"
    >
      <p-fluid>
        <form [formGroup]="form" (ngSubmit)="submit()" class="form-stack" novalidate>
          @if (error()) {
            <p-message severity="error" data-testid="rate-error">{{ error() }}</p-message>
          }
          <div class="form-field">
            <label for="rate-name">{{ 'catalog.taxes.rates.name' | transloco }}</label>
            <input
              pInputText
              id="rate-name"
              formControlName="name"
              maxlength="100"
              data-testid="rate-name"
            />
            <app-field-error [control]="form.controls.name" />
          </div>
          <div class="form-grid">
            <div class="form-field">
              <label for="rate-type">{{ 'catalog.taxes.rates.type' | transloco }}</label>
              <p-select
                inputId="rate-type"
                formControlName="type"
                [options]="typeOptions()"
                optionLabel="label"
                optionValue="value"
                appendTo="body"
              />
            </div>
            <div class="form-field">
              <label for="rate-rate">
                {{
                  (form.controls.type.value === 'PERCENT'
                    ? 'catalog.taxes.rates.ratePercent'
                    : 'catalog.taxes.rates.rateAmount'
                  ) | transloco
                }}
              </label>
              <input
                pInputText
                id="rate-rate"
                formControlName="rate"
                inputmode="decimal"
                data-testid="rate-rate"
              />
              <app-field-error [control]="form.controls.rate" />
            </div>
            <div class="form-field">
              <label for="rate-from">{{ 'catalog.taxes.rates.validFrom' | transloco }}</label>
              <input pInputText id="rate-from" type="date" formControlName="valid_from" />
              <app-field-error [control]="form.controls.valid_from" />
            </div>
            <div class="form-field">
              <label for="rate-to">{{ 'catalog.taxes.rates.validTo' | transloco }}</label>
              <input pInputText id="rate-to" type="date" formControlName="valid_to" />
              <app-field-error [control]="form.controls.valid_to" />
            </div>
            <div class="form-field">
              <label for="rate-fiscal">{{ 'catalog.taxes.rates.fiscalCode' | transloco }}</label>
              <input pInputText id="rate-fiscal" formControlName="fiscal_code" maxlength="20" />
              <app-field-error [control]="form.controls.fiscal_code" />
            </div>
          </div>
          <small class="field-hint">{{ 'catalog.taxes.rates.datesHint' | transloco }}</small>
          <div class="switch-row">
            <p-toggleswitch inputId="rate-compound" formControlName="is_compound" />
            <label for="rate-compound">{{ 'catalog.taxes.rates.compound' | transloco }}</label>
          </div>
          @if (rate()) {
            <div class="switch-row">
              <p-toggleswitch inputId="rate-active" formControlName="active" />
              <label for="rate-active">{{ 'catalog.taxes.rates.active' | transloco }}</label>
            </div>
          }
          <div class="actions">
            <span class="spacer"></span>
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
              data-testid="rate-save"
            />
          </div>
        </form>
      </p-fluid>
    </p-dialog>
  `,
  styles: `
    .switch-row,
    .actions {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }
    .spacer {
      flex: 1;
    }
  `,
})
export class TaxRateDialogComponent {
  private readonly api = inject(TaxesApi);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  readonly rate = input<TaxRate | null>(null);
  readonly saved = output<TaxRate>();
  /** Emitted when the server version moved: the parent reloads. */
  readonly stale = output<void>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly typeOptions = computed(() =>
    (['PERCENT', 'FIXED_PER_UNIT'] as const).map((value) => ({
      value,
      label: this.i18n.translate(`catalog.taxes.rates.types.${value}`),
    })),
  );

  protected readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100)],
    }),
    type: new FormControl<TaxRateType>('PERCENT', { nonNullable: true }),
    rate: new FormControl('', {
      nonNullable: true,
      validators: [rateValidator],
    }),
    is_compound: new FormControl(false, { nonNullable: true }),
    fiscal_code: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(20)] }),
    valid_from: new FormControl('', { nonNullable: true }),
    valid_to: new FormControl('', { nonNullable: true }),
    active: new FormControl(true, { nonNullable: true }),
  });

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      const r = this.rate();
      this.error.set(null);
      this.form.reset({
        name: r?.name ?? '',
        type: r?.type ?? 'PERCENT',
        rate: r ? trimRate(r.rate) : '',
        is_compound: r?.is_compound ?? false,
        fiscal_code: r?.fiscal_code ?? '',
        valid_from: r?.valid_from ?? '',
        valid_to: r?.valid_to ?? '',
        active: (r?.status ?? 'ACTIVE') === 'ACTIVE',
      });
    });
    this.form.controls.type.valueChanges.subscribe(() =>
      this.form.controls.rate.updateValueAndValidity(),
    );
  }

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    const v = this.form.getRawValue();
    const existing = this.rate();
    const rate = toRateString(v.rate) as string;
    const fiscal = v.fiscal_code.trim() || null;
    this.busy.set(true);
    this.error.set(null);
    try {
      let result: TaxRate;
      if (existing) {
        const body: UpdateTaxRateRequest = {};
        if (v.name.trim() !== existing.name) body.name = v.name.trim();
        if (v.type !== existing.type) body.type = v.type;
        if (rate !== existing.rate) body.rate = rate;
        if (v.is_compound !== existing.is_compound) body.is_compound = v.is_compound;
        if (fiscal !== existing.fiscal_code) body.fiscal_code = fiscal;
        if ((v.valid_from || null) !== existing.valid_from) body.valid_from = v.valid_from || null;
        if ((v.valid_to || null) !== existing.valid_to) body.valid_to = v.valid_to || null;
        const status: TaxStatus = v.active ? 'ACTIVE' : 'INACTIVE';
        if (status !== existing.status) body.status = status;
        if (!Object.keys(body).length) {
          this.visible.set(false);
          return;
        }
        result = await firstValueFrom(this.api.updateRate(existing.id, body, existing.version));
      } else {
        result = await firstValueFrom(
          this.api.createRate({
            name: v.name.trim(),
            type: v.type,
            rate,
            is_compound: v.is_compound,
            fiscal_code: fiscal,
            valid_from: v.valid_from || null,
            valid_to: v.valid_to || null,
          }),
        );
      }
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('admin.common.saved'),
        life: 3000,
      });
      this.saved.emit(result);
      this.visible.set(false);
    } catch (e) {
      const r = mapSaveError(this.form, e, this.i18n, { RATE_PERIOD_OVERLAP: 'valid_from' });
      this.error.set(r.banner);
      if (r.stale) this.stale.emit();
    } finally {
      this.busy.set(false);
    }
  }
}
