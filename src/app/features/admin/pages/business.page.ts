// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { FluidModule } from 'primeng/fluid';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { AuthStore } from '@core/auth/auth.store';
import { BusinessSettingsLoader } from '@core/settings/business-settings.loader';
import { AuthImagePipe } from '@shared/pipes/auth-image.pipe';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { applyApiErrors, applyCodeError } from '@shared/forms/form-error-mapper';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { MoneyInputComponent } from '@shared/ui/money-input/money-input.component';
import { COUNTRY_CODES, LOCALES, timeZones } from '@shared/util/geo-options';
import { BusinessApi, LOGO_MAX_BYTES, validateLogoFile } from '../data/business.api';
import {
  BusinessFormValue,
  buildBusinessPatch,
  isEmptyPatch,
  toFormValue,
} from '../data/business-diff';
import { BusinessSettings, CurrencyInfo, RoundingMode } from '../data/models';

const req = { nonNullable: true as const, validators: [Validators.required] };

/** CFG-01: business settings + logo. PATCH with If-Match, only changed fields. */
@Component({
  selector: 'app-business-page',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    FluidModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    ToggleSwitchModule,
    AuthImagePipe,
    FieldErrorComponent,
    MoneyInputComponent,
    PageHeaderComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'admin.business.title' | transloco"
      [subtitle]="'admin.business.subtitle' | transloco"
    />

    @if (settings(); as s) {
      <div class="layout">
        <p-fluid>
          <form [formGroup]="form" (ngSubmit)="save()" class="panel form-stack" novalidate>
            @if (error()) {
              <p-message severity="error" data-testid="business-error">{{ error() }}</p-message>
            }
            @if (!canEdit()) {
              <p-message severity="info">{{ 'admin.common.readOnly' | transloco }}</p-message>
            }
            <div class="form-grid">
              <div class="form-field">
                <label for="legal_name">{{ 'admin.business.legalName' | transloco }}</label>
                <input pInputText id="legal_name" formControlName="legal_name" maxlength="200" />
                <app-field-error [control]="form.controls.legal_name" />
              </div>
              <div class="form-field">
                <label for="trade_name">{{ 'admin.business.tradeName' | transloco }}</label>
                <input pInputText id="trade_name" formControlName="trade_name" maxlength="200" />
              </div>
              <div class="form-field">
                <label for="tax_id">{{ 'admin.business.taxId' | transloco }}</label>
                <input pInputText id="tax_id" formControlName="tax_id" data-testid="tax-id" />
                <app-field-error [control]="form.controls.tax_id" />
              </div>
              <div class="form-field">
                <label for="country_code">{{ 'admin.business.country' | transloco }}</label>
                <p-select
                  inputId="country_code"
                  formControlName="country_code"
                  [options]="countries()"
                  optionLabel="label"
                  optionValue="code"
                  [filter]="true"
                />
              </div>
              <div class="form-field">
                <label for="address">{{ 'admin.business.address' | transloco }}</label>
                <input pInputText id="address" formControlName="address" />
              </div>
              <div class="form-field">
                <label for="city">{{ 'admin.business.city' | transloco }}</label>
                <input pInputText id="city" formControlName="city" />
              </div>
              <div class="form-field">
                <label for="base_currency">{{ 'admin.business.currency' | transloco }}</label>
                <p-select
                  inputId="base_currency"
                  formControlName="base_currency"
                  [options]="currencyOptions()"
                  optionLabel="label"
                  optionValue="code"
                  [filter]="true"
                />
                @if (s.currency_locked) {
                  <small class="field-hint" data-testid="currency-locked">
                    <i class="pi pi-lock" aria-hidden="true"></i>
                    {{ 'admin.business.currencyLocked' | transloco }}
                  </small>
                }
                <app-field-error [control]="form.controls.base_currency" />
              </div>
              <div class="form-field">
                <label for="timezone">{{ 'admin.business.timezone' | transloco }}</label>
                <p-select
                  inputId="timezone"
                  formControlName="timezone"
                  [options]="zones"
                  [filter]="true"
                />
              </div>
              <div class="form-field">
                <label for="locale">{{ 'admin.business.locale' | transloco }}</label>
                <p-select
                  inputId="locale"
                  formControlName="locale"
                  [options]="locales"
                  optionLabel="label"
                  optionValue="value"
                />
              </div>
              <div class="form-field">
                <label for="rounding_mode">{{ 'admin.business.roundingMode' | transloco }}</label>
                <p-select
                  inputId="rounding_mode"
                  formControlName="rounding_mode"
                  [options]="roundingModes"
                  optionValue="value"
                >
                  <ng-template #selectedItem let-o>{{
                    'setup.rounding.' + o.value | transloco
                  }}</ng-template>
                  <ng-template #item let-o>{{
                    'setup.rounding.' + o.value | transloco
                  }}</ng-template>
                </p-select>
              </div>
              <div class="form-field">
                <label for="cash_rounding_increment">{{
                  'admin.business.cashRounding' | transloco
                }}</label>
                <app-money-input
                  inputId="cash_rounding_increment"
                  formControlName="cash_rounding_increment"
                />
                <small class="field-hint">{{
                  'admin.business.cashRoundingHint' | transloco
                }}</small>
                <app-field-error [control]="form.controls.cash_rounding_increment" />
              </div>
            </div>

            <div class="switch-row">
              <p-toggleswitch inputId="prices_include_tax" formControlName="prices_include_tax" />
              <label for="prices_include_tax">
                {{ 'admin.business.pricesIncludeTax' | transloco }}
                <small class="field-hint">{{
                  'admin.business.pricesIncludeTaxHint' | transloco
                }}</small>
              </label>
            </div>
            <div class="switch-row">
              <p-toggleswitch
                inputId="require_discount_reason"
                formControlName="require_discount_reason"
              />
              <label for="require_discount_reason">{{
                'admin.business.requireDiscountReason' | transloco
              }}</label>
            </div>

            @if (canEdit()) {
              <div class="actions">
                <p-button
                  type="button"
                  severity="secondary"
                  [outlined]="true"
                  [label]="'common.cancel' | transloco"
                  [disabled]="busy() || form.pristine"
                  (onClick)="resetForm()"
                />
                <p-button
                  type="submit"
                  [label]="'common.save' | transloco"
                  [loading]="busy()"
                  [disabled]="form.pristine"
                  data-testid="business-save"
                />
              </div>
            }
          </form>
        </p-fluid>

        <section class="panel logo" [attr.aria-label]="'admin.business.logo' | transloco">
          <h2>{{ 'admin.business.logo' | transloco }}</h2>
          <div class="previews">
            <figure>
              <div class="preview">
                @if (s.logo_asset_id; as id) {
                  <img [src]="id | authImage" [alt]="'admin.business.logo' | transloco" />
                } @else {
                  <i class="pi pi-image" aria-hidden="true"></i>
                }
              </div>
              <figcaption>{{ 'admin.business.logoColor' | transloco }}</figcaption>
            </figure>
            <figure>
              <div class="preview preview--mono">
                @if (s.logo_mono_asset_id; as id) {
                  <img [src]="id | authImage" [alt]="'admin.business.logoMono' | transloco" />
                } @else {
                  <i class="pi pi-image" aria-hidden="true"></i>
                }
              </div>
              <figcaption>{{ 'admin.business.logoMono' | transloco }}</figcaption>
            </figure>
          </div>
          <small class="field-hint">{{ 'admin.business.logoHint' | transloco }}</small>
          @if (logoError()) {
            <p-message severity="error" data-testid="logo-error">{{ logoError() }}</p-message>
          }
          @if (canEdit()) {
            <input
              #file
              type="file"
              hidden
              accept="image/png,image/jpeg,image/svg+xml"
              data-testid="logo-input"
              (change)="onLogo($event)"
            />
            <p-button
              type="button"
              icon="pi pi-upload"
              [label]="'admin.business.uploadLogo' | transloco"
              [loading]="uploading()"
              (onClick)="file.click()"
            />
          }
        </section>
      </div>
    } @else if (loadFailed()) {
      <p-message severity="error">{{ 'admin.common.loadError' | transloco }}</p-message>
    } @else {
      <p>{{ 'common.loading' | transloco }}</p>
    }
  `,
  styles: `
    .layout {
      display: grid;
      gap: 1rem;
      grid-template-columns: 1fr;
      align-items: start;
    }
    @media (min-width: 1200px) {
      .layout {
        grid-template-columns: minmax(0, 2fr) minmax(18rem, 1fr);
      }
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
    .logo {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }
    .logo h2 {
      margin: 0;
      font-size: 1.1rem;
    }
    .previews {
      display: flex;
      gap: 1rem;
      flex-wrap: wrap;
    }
    figure {
      margin: 0;
      text-align: center;
    }
    .preview {
      display: grid;
      place-items: center;
      width: 9rem;
      height: 9rem;
      border: 1px dashed var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      background: #fff;
      overflow: hidden;
      color: #595959;
    }
    .preview img {
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
    }
    figcaption {
      margin-top: 0.25rem;
      color: var(--p-text-muted-color);
    }
  `,
})
export class BusinessPage implements OnInit {
  private readonly api = inject(BusinessApi);
  private readonly loader = inject(BusinessSettingsLoader);
  private readonly auth = inject(AuthStore);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);
  private readonly lang = toSignal(this.i18n.langChanges$, {
    initialValue: this.i18n.getActiveLang(),
  });

  protected readonly settings = signal<BusinessSettings | null>(null);
  protected readonly currencies = signal<CurrencyInfo[]>([]);
  protected readonly busy = signal(false);
  protected readonly uploading = signal(false);
  protected readonly loadFailed = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly logoError = signal<string | null>(null);
  protected readonly canEdit = computed(() => this.auth.hasPermission('settings.business.update'));

  protected readonly zones = timeZones();
  protected readonly locales = LOCALES.map((l) => ({ label: l, value: l }));
  protected readonly roundingModes: { value: RoundingMode }[] = [
    { value: 'HALF_UP' },
    { value: 'HALF_EVEN' },
  ];
  protected readonly countries = computed(() => {
    const names = new Intl.DisplayNames([this.lang()], { type: 'region' });
    return COUNTRY_CODES.map((code) => ({ code, label: `${names.of(code) ?? code} (${code})` }));
  });
  protected readonly currencyOptions = computed(() =>
    this.currencies().map((c) => ({ code: c.code, label: `${c.code} - ${c.name}` })),
  );

  protected readonly form = new FormGroup({
    legal_name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    trade_name: new FormControl('', { nonNullable: true }),
    tax_id: new FormControl('', req),
    address: new FormControl('', { nonNullable: true }),
    city: new FormControl('', { nonNullable: true }),
    country_code: new FormControl('CO', req),
    base_currency: new FormControl('COP', req),
    timezone: new FormControl('America/Bogota', req),
    locale: new FormControl('es-CO', req),
    prices_include_tax: new FormControl(true, { nonNullable: true }),
    rounding_mode: new FormControl<RoundingMode>('HALF_UP', req),
    cash_rounding_increment: new FormControl<string | null>(null),
    require_discount_reason: new FormControl(false, { nonNullable: true }),
  });

  ngOnInit(): void {
    void this.load();
    void this.loader
      .loadCurrencies()
      .then((c) => this.currencies.set(c))
      .catch(() => undefined);
  }

  protected async load(): Promise<void> {
    try {
      this.setSettings(await firstValueFrom(this.api.get()));
      this.loadFailed.set(false);
    } catch {
      this.loadFailed.set(true);
    }
  }

  protected resetForm(): void {
    const s = this.settings();
    if (s) this.setSettings(s);
  }

  private setSettings(s: BusinessSettings): void {
    this.settings.set(s);
    this.form.reset(toFormValue(s));
    this.form.controls.base_currency[s.currency_locked || !this.canEdit() ? 'disable' : 'enable']();
    if (!this.canEdit()) this.form.disable();
    this.form.markAsPristine();
  }

  protected async save(): Promise<void> {
    const s = this.settings();
    if (!s || this.busy()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const raw = this.form.getRawValue() as BusinessFormValue;
    const patch = buildBusinessPatch(s, raw);
    if (isEmptyPatch(patch)) {
      this.toast.add({ severity: 'info', summary: this.i18n.translate('admin.common.noChanges') });
      this.form.markAsPristine();
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const updated = await firstValueFrom(this.api.patch(patch, s.version));
      this.setSettings(updated);
      await this.loader.applySettings(updated);
      this.toast.add({ severity: 'success', summary: this.i18n.translate('admin.common.saved') });
    } catch (e) {
      await this.onSaveError(e);
    } finally {
      this.busy.set(false);
    }
  }

  private async onSaveError(e: unknown): Promise<void> {
    if (isVersionConflict(e)) {
      await this.load();
      this.error.set(this.i18n.translate('admin.common.stale'));
      return;
    }
    if (isApiError(e)) {
      const { mapped, unmapped } = applyApiErrors(this.form, e);
      const pinned = applyCodeError(this.form, e, {
        INVALID_TAX_ID: 'tax_id',
        CURRENCY_LOCKED: 'base_currency',
      });
      if (unmapped.length || (!pinned && !mapped.length))
        this.error.set(apiErrorMessage(this.i18n, e));
    } else this.error.set(apiErrorMessage(this.i18n, e));
  }

  protected async onLogo(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.logoError.set(null);
    const invalid = validateLogoFile(file);
    if (invalid) {
      this.logoError.set(
        this.i18n.translate(`apiErrors.${invalid}`, { max: LOGO_MAX_BYTES / 1024 / 1024 }),
      );
      return;
    }
    this.uploading.set(true);
    try {
      await firstValueFrom(this.api.uploadLogo(file));
      // The response shape is the command result; re-read the document for the new asset ids and version.
      const fresh = await firstValueFrom(this.api.get());
      this.settings.set(fresh);
      if (this.form.pristine) this.setSettings(fresh);
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('admin.business.logoSaved'),
      });
    } catch (e) {
      this.logoError.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.uploading.set(false);
    }
  }
}
