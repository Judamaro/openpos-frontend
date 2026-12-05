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
  untracked,
} from '@angular/core';
import {
  AbstractControl,
  FormArray,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { FluidModule } from 'primeng/fluid';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { firstValueFrom } from 'rxjs';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { MoneyInputComponent } from '@shared/ui/money-input/money-input.component';
import { BarcodeSymbology, detectSymbology, validateBarcode } from '@shared/util/barcode';
import { PatchVariantRequest, Product, Variant } from '../data/models';
import { normalizeBarcodes } from '../data/product-form';
import { ProductsApi } from '../data/products.api';
import { mapSaveError } from '../data/save-error';
import { optionValuesOf, sameOptionValues } from '../data/variant-options';

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * CAT-02: adds a variant to a product (`POST /products/{id}/variants`, with price and cost) or edits one
 * (`PATCH /variants/{id}`: SKU, threshold, barcodes and option values; prices go through the price card).
 */
@Component({
  selector: 'app-variant-dialog',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    FluidModule,
    InputNumberModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    FieldErrorComponent,
    MoneyInputComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [header]="(variant() ? 'catalog.variants.edit' : 'catalog.variants.add') | transloco"
      [style]="{ width: '36rem' }"
      [breakpoints]="breakpoints"
      [closable]="!busy()"
      [closeOnEscape]="!busy()"
    >
      <p-fluid>
        <form
          [formGroup]="form"
          (ngSubmit)="submit()"
          class="form-stack"
          novalidate
          data-testid="variant-dialog"
        >
          @if (error()) {
            <p-message severity="error" data-testid="variant-error">{{ error() }}</p-message>
          }
          @if (axes().length) {
            <div class="form-grid" formGroupName="option_values">
              @for (o of axes(); track o.id) {
                <div class="form-field">
                  <label [for]="'var-opt-' + o.id">{{ o.name }}</label>
                  <p-select
                    [inputId]="'var-opt-' + o.id"
                    [formControlName]="o.id"
                    [options]="o.values"
                    optionLabel="value"
                    optionValue="value"
                    appendTo="body"
                    [attr.data-testid]="'variant-option-' + o.name"
                  />
                  <app-field-error [control]="form.controls.option_values.controls[o.id]" />
                </div>
              }
            </div>
          }
          <div class="form-grid">
            <div class="form-field">
              <label for="var-sku">{{ 'catalog.products.sku' | transloco }}</label>
              <input
                pInputText
                id="var-sku"
                formControlName="sku"
                maxlength="64"
                [placeholder]="'catalog.products.skuAuto' | transloco"
                data-testid="variant-sku"
              />
              <app-field-error [control]="form.controls.sku" />
            </div>
            <div class="form-field">
              <label for="var-low">{{ 'catalog.products.lowStock' | transloco }}</label>
              <p-inputnumber
                inputId="var-low"
                formControlName="low_stock_threshold"
                [min]="0"
                [maxFractionDigits]="3"
                [useGrouping]="false"
              />
            </div>
            @if (!variant()) {
              <div class="form-field">
                <label for="var-price">{{ 'catalog.products.price' | transloco }}</label>
                <app-money-input
                  inputId="var-price"
                  formControlName="price"
                  data-testid="variant-price"
                />
                <app-field-error [control]="form.controls.price" />
              </div>
              <div class="form-field">
                <label for="var-cost">{{ 'catalog.products.cost' | transloco }}</label>
                <app-money-input inputId="var-cost" formControlName="cost" />
              </div>
            }
          </div>

          <div class="form-field">
            <span class="label">{{ 'catalog.products.barcodes' | transloco }}</span>
            <div formArrayName="barcodes" class="barcodes">
              @for (c of form.controls.barcodes.controls; track c; let i = $index) {
                <div class="barcode-row">
                  <input
                    pInputText
                    [formControlName]="i"
                    inputmode="numeric"
                    maxlength="64"
                    [attr.aria-label]="'catalog.products.barcode' | transloco"
                  />
                  <p-button
                    type="button"
                    icon="pi pi-times"
                    [text]="true"
                    severity="danger"
                    [ariaLabel]="'common.remove' | transloco"
                    (onClick)="removeBarcode(i)"
                  />
                </div>
                @if (c.errors?.['barcode'] && (c.touched || c.dirty)) {
                  <small class="field-error" role="alert">{{
                    (c.errors?.['barcode'] === 'checksum'
                      ? 'apiErrors.BARCODE_CHECKSUM_INVALID'
                      : 'catalog.products.barcodeFormat'
                    ) | transloco
                  }}</small>
                }
              }
            </div>
            <div>
              <p-button
                type="button"
                icon="pi pi-plus"
                severity="secondary"
                [outlined]="true"
                size="small"
                [label]="'catalog.products.addBarcode' | transloco"
                (onClick)="addBarcode()"
              />
            </div>
          </div>

          <div class="actions">
            <span class="spacer"></span>
            <p-button
              type="button"
              severity="secondary"
              [outlined]="true"
              [label]="'common.cancel' | transloco"
              [disabled]="busy()"
              (onClick)="visible.set(false)"
            />
            <p-button
              type="submit"
              [label]="'common.save' | transloco"
              [loading]="busy()"
              [disabled]="staleRecord()"
              data-testid="variant-save"
            />
          </div>
        </form>
      </p-fluid>
    </p-dialog>
  `,
  styles: `
    .label {
      font-weight: 500;
    }
    .barcodes {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }
    .barcode-row {
      display: flex;
      gap: 0.5rem;
      align-items: center;
    }
    .barcode-row input {
      flex: 1;
      min-width: 0;
    }
    .field-error {
      color: var(--app-danger-text);
    }
    .actions {
      display: flex;
      gap: 0.5rem;
    }
    .spacer {
      flex: 1;
    }
  `,
})
export class VariantDialogComponent {
  private readonly api = inject(ProductsApi);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  readonly product = input.required<Product>();
  /** The variant to edit; null to add one. */
  readonly variant = input<Variant | null>(null);
  readonly saved = output<Variant>();
  /** The variant version moved under us: the parent reloads the product. */
  readonly stale = output<void>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** The variant changed on the server: this opening cannot save; it has to be reopened on the reloaded variant. */
  protected readonly staleRecord = signal(false);
  /** Symbology of each code the variant already has: a stored code is checked with it, not with a guess. */
  private known = new Map<string, BarcodeSymbology>();
  protected readonly axes = computed(() =>
    [...(this.product().options ?? [])].sort((a, b) => a.position - b.position),
  );

  protected readonly form = new FormGroup({
    /** One control per axis, keyed by the axis id (never by its name, which is free text). */
    option_values: new FormGroup<Record<string, FormControl<string | null>>>({}),
    sku: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(64)] }),
    price: new FormControl<string | null>(null),
    cost: new FormControl<string | null>(null),
    low_stock_threshold: new FormControl<number | null>(null),
    barcodes: new FormArray<FormControl<string>>([]),
  });

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      untracked(() => this.reset());
    });
  }

  private reset(): void {
    const v = this.variant();
    this.known = new Map((v?.barcodes ?? []).map((b) => [b.code, b.symbology]));
    const values = new Map((v?.option_values ?? []).map((ov) => [ov.option_id, ov.value]));
    const group = this.form.controls.option_values;
    Object.keys(group.controls).forEach((k) => group.removeControl(k as never));
    for (const o of this.axes())
      group.addControl(
        o.id,
        new FormControl<string | null>(values.get(o.id) ?? null, Validators.required),
      );
    this.form.controls.price.setValidators(v ? [] : [Validators.required]);
    this.form.controls.barcodes.clear();
    (v?.barcodes ?? []).forEach((b) => this.addBarcode(b.code));
    this.form.patchValue({
      sku: v?.sku ?? '',
      price: v ? null : this.product().variant.price,
      cost: v ? null : this.product().variant.cost,
      low_stock_threshold: v?.low_stock_threshold != null ? Number(v.low_stock_threshold) : null,
    });
    this.form.markAsPristine();
    this.form.markAsUntouched();
    this.form.controls.price.updateValueAndValidity();
    this.error.set(null);
    this.staleRecord.set(false);
  }

  private readonly barcodeValidator = (c: AbstractControl): ValidationErrors | null => {
    const code = String(c.value ?? '').trim();
    if (!code) return null;
    const problem = validateBarcode(code, this.known.get(code) ?? detectSymbology(code));
    return problem ? { barcode: problem } : null;
  };

  protected addBarcode(code = ''): void {
    this.form.controls.barcodes.push(
      new FormControl(code, { nonNullable: true, validators: [this.barcodeValidator] }),
    );
  }

  protected removeBarcode(i: number): void {
    this.form.controls.barcodes.removeAt(i);
    this.form.markAsDirty();
  }

  /** A code the variant already had keeps its symbology (it may have been picked by hand); new ones are detected. */
  private barcodes() {
    return normalizeBarcodes(
      this.form.controls.barcodes.value.map((code) => ({
        code,
        symbology: this.known.get(code.trim()) ?? detectSymbology(code.trim()),
      })),
    );
  }

  /** `{ axis name: value }`, the shape the API takes. */
  private optionValues(): Record<string, string> {
    const raw = this.form.controls.option_values.getRawValue();
    return Object.fromEntries(this.axes().map((o) => [o.name, raw[o.id] ?? '']));
  }

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy() || this.staleRecord()) return;
    const raw = this.form.getRawValue();
    const threshold = raw.low_stock_threshold === null ? null : String(raw.low_stock_threshold);
    const existing = this.variant();
    this.busy.set(true);
    this.error.set(null);
    try {
      let result: Variant;
      if (existing) {
        const body: PatchVariantRequest = {};
        const sku = raw.sku.trim();
        if (sku && sku !== existing.sku) body.sku = sku;
        const current =
          existing.low_stock_threshold === null ? null : Number(existing.low_stock_threshold);
        if (raw.low_stock_threshold !== current) body.low_stock_threshold = threshold;
        const barcodes = this.barcodes();
        if (!sameJson(barcodes, existing.barcodes)) body.barcodes = barcodes;
        const values = this.optionValues();
        if (this.axes().length && !sameOptionValues(values, optionValuesOf(existing)))
          body.option_values = values;
        if (!Object.keys(body).length) {
          this.visible.set(false);
          return;
        }
        result = await firstValueFrom(this.api.updateVariant(existing.id, body, existing.version));
      } else {
        result = await firstValueFrom(
          this.api.createVariant(this.product().id, {
            sku: raw.sku.trim() || null,
            price: raw.price ?? '0',
            cost: raw.cost,
            low_stock_threshold: threshold,
            barcodes: this.barcodes(),
            option_values: this.optionValues(),
          }),
        );
      }
      this.visible.set(false);
      this.saved.emit(result);
    } catch (e) {
      const r = mapSaveError(this.form, e, this.i18n, {
        SKU_TAKEN: 'sku',
        ZERO_PRICE_NOT_ALLOWED: 'price',
      });
      if (r.stale) {
        this.error.set(this.i18n.translate('catalog.variants.staleReopen'));
        this.staleRecord.set(true);
        this.stale.emit();
      } else this.error.set(r.banner);
    } finally {
      this.busy.set(false);
    }
  }
}
