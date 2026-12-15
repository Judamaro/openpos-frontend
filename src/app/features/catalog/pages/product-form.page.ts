// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  input,
  signal,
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
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { FluidModule } from 'primeng/fluid';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { firstValueFrom } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { isApiError } from '@core/api/problem';
import { Category } from '@shared/catalog/category-tree';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { AuthImagePipe } from '@shared/pipes/auth-image.pipe';
import { CategoryTreeSelectComponent } from '@shared/ui/category-tree-select/category-tree-select.component';
import { MoneyInputComponent } from '@shared/ui/money-input/money-input.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import {
  BARCODE_SYMBOLOGIES,
  BarcodeSymbology,
  detectSymbology,
  validateBarcode,
} from '@shared/util/barcode';
import { uuid7 } from '@shared/util/uuid7';
import { EffectiveTaxCardComponent } from '../components/effective-tax-card.component';
import { ProductPriceCardComponent } from '../components/product-price-card.component';
import { ProductVariantsCardComponent } from '../components/product-variants-card.component';
import { ProductModifiersCardComponent } from '../components/product-modifiers-card.component';
import { CategoriesApi } from '../data/categories.api';
import { Product, SellBy, TaxProfile, Variant, WEIGHT_UOMS } from '../data/models';
import {
  ProductFormValue,
  effectiveUom,
  toCreateRequest,
  toFormValue,
  toUpdateRequest,
} from '../data/product-form';
import { ProductsApi } from '../data/products.api';
import { mapSaveError } from '../data/save-error';
import { TaxesApi } from '../data/taxes.api';
import { variantLabel } from '../data/variant-options';

type BarcodeGroup = FormGroup<{
  code: FormControl<string>;
  symbology: FormControl<BarcodeSymbology>;
}>;

/** Cross-field check of a barcode row: the code must satisfy its symbology (check digit for EAN/UPC). */
function barcodeValidator(c: AbstractControl): ValidationErrors | null {
  const symbology = c.parent?.get('symbology')?.value as BarcodeSymbology | undefined;
  const code = String(c.value ?? '').trim();
  if (!code) return null;
  const problem = validateBarcode(code, symbology ?? 'CODE128');
  return problem ? { barcode: problem } : null;
}

/**
 * CAT-01 / CAT-02: create (`/catalog/products/new`) or edit/detail (`/catalog/products/:id`) a product. A new product
 * gets its default variant here; the detail adds the variants card (options, variants) once the product exists.
 */
@Component({
  selector: 'app-product-form-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    FluidModule,
    InputNumberModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    TextareaModule,
    ToggleSwitchModule,
    AuthImagePipe,
    CategoryTreeSelectComponent,
    EffectiveTaxCardComponent,
    FieldErrorComponent,
    MoneyInputComponent,
    PageHeaderComponent,
    ProductPriceCardComponent,
    ProductVariantsCardComponent,
    ProductModifiersCardComponent,
    StatusTagComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="product()?.name ?? ('catalog.products.new' | transloco)"
      [subtitle]="product() ? product()!.variant.sku : ''"
    >
      @if (product(); as p) {
        <app-status-tag [status]="p.status" [label]="'catalog.status.' + p.status | transloco" />
        @if (canUpdate()) {
          <p-button
            [icon]="p.status === 'ACTIVE' ? 'pi pi-inbox' : 'pi pi-replay'"
            severity="secondary"
            [outlined]="true"
            [label]="
              (p.status === 'ACTIVE' ? 'catalog.products.archive' : 'catalog.products.restore')
                | transloco
            "
            (onClick)="toggleArchive()"
          />
        }
      }
      <p-button
        icon="pi pi-arrow-left"
        severity="secondary"
        [text]="true"
        [label]="'catalog.products.backToList' | transloco"
        routerLink="/catalog/products"
      />
    </app-page-header>

    @if (loadError()) {
      <p-message severity="error">{{ loadError() }}</p-message>
    } @else if (ready()) {
      <div class="layout">
        <div class="main">
          <form [formGroup]="form" (ngSubmit)="submit()" class="panel form-stack" novalidate>
            @if (error()) {
              <p-message severity="error" data-testid="product-error">{{ error() }}</p-message>
            }
            @if (readOnly()) {
              <p-message severity="info">{{ 'admin.common.readOnly' | transloco }}</p-message>
            }
            <p-fluid>
              <div class="form-stack">
                <div class="form-field">
                  <label for="p-name">{{ 'catalog.products.name' | transloco }}</label>
                  <input
                    pInputText
                    id="p-name"
                    formControlName="name"
                    maxlength="200"
                    data-testid="product-name"
                  />
                  <app-field-error [control]="form.controls.name" />
                </div>
                <div class="form-grid">
                  <div class="form-field">
                    <label for="p-brand">{{ 'catalog.products.brand' | transloco }}</label>
                    <input pInputText id="p-brand" formControlName="brand" maxlength="100" />
                    <app-field-error [control]="form.controls.brand" />
                  </div>
                  <div class="form-field">
                    <label for="p-category">{{ 'catalog.products.category' | transloco }}</label>
                    <app-category-tree-select
                      inputId="p-category"
                      formControlName="category_id"
                      [categories]="categories()"
                      [placeholder]="'catalog.products.noCategory' | transloco"
                    />
                    <app-field-error [control]="form.controls.category_id" />
                  </div>
                </div>
                <div class="form-field">
                  <label for="p-desc">{{ 'catalog.products.description' | transloco }}</label>
                  <textarea pTextarea id="p-desc" formControlName="description" rows="3"></textarea>
                  <app-field-error [control]="form.controls.description" />
                </div>
                @if (profilesAvailable()) {
                  <div class="form-field">
                    <label for="p-tax">{{ 'catalog.products.taxProfile' | transloco }}</label>
                    <p-select
                      inputId="p-tax"
                      formControlName="tax_profile_id"
                      [options]="profiles()"
                      optionLabel="name"
                      optionValue="id"
                      [showClear]="true"
                      [placeholder]="'catalog.products.inheritTax' | transloco"
                      appendTo="body"
                    />
                    <app-field-error [control]="form.controls.tax_profile_id" />
                  </div>
                }

                <h2>{{ 'catalog.products.sectionSelling' | transloco }}</h2>
                <div class="form-grid">
                  <div class="form-field">
                    <label for="p-sellby">{{ 'catalog.products.sellBy' | transloco }}</label>
                    <p-select
                      inputId="p-sellby"
                      formControlName="sell_by"
                      [options]="sellByOptions()"
                      optionLabel="label"
                      optionValue="value"
                      appendTo="body"
                      (onChange)="onSellByChange($event.value)"
                    />
                  </div>
                  @if (form.controls.sell_by.value === 'WEIGHT') {
                    <div class="form-field">
                      <label for="p-uom">{{ 'catalog.products.uom' | transloco }}</label>
                      <p-select
                        inputId="p-uom"
                        formControlName="uom"
                        [options]="uoms"
                        appendTo="body"
                      />
                    </div>
                  }
                </div>
                <div class="switches">
                  <label class="switch-row" for="p-track">
                    <p-toggleswitch inputId="p-track" formControlName="track_stock" />
                    {{ 'catalog.products.trackStock' | transloco }}
                  </label>
                  <label class="switch-row" for="p-negstock">
                    <p-toggleswitch inputId="p-negstock" formControlName="allow_negative_stock" />
                    {{ 'catalog.products.allowNegativeStock' | transloco }}
                  </label>
                  <label class="switch-row" for="p-zero">
                    <p-toggleswitch inputId="p-zero" formControlName="allow_zero_price" />
                    {{ 'catalog.products.allowZeroPrice' | transloco }}
                  </label>
                  <label class="switch-row" for="p-nodisc">
                    <p-toggleswitch inputId="p-nodisc" formControlName="no_discount" />
                    {{ 'catalog.products.noDiscount' | transloco }}
                  </label>
                </div>

                @if (hasOptions()) {
                  <p class="field-hint" data-testid="variant-managed-hint">
                    {{ 'catalog.variants.managedHint' | transloco }}
                  </p>
                } @else {
                  <h2>{{ 'catalog.products.sectionVariant' | transloco }}</h2>
                  <div class="form-grid">
                    <div class="form-field">
                      <label for="p-sku">{{ 'catalog.products.sku' | transloco }}</label>
                      <input
                        pInputText
                        id="p-sku"
                        formControlName="sku"
                        maxlength="64"
                        [placeholder]="'catalog.products.skuAuto' | transloco"
                        data-testid="product-sku"
                      />
                      <app-field-error [control]="form.controls.sku" />
                    </div>
                    <div class="form-field">
                      <label for="p-suffix">{{ 'catalog.products.nameSuffix' | transloco }}</label>
                      <input
                        pInputText
                        id="p-suffix"
                        formControlName="name_suffix"
                        maxlength="100"
                      />
                      <app-field-error [control]="form.controls.name_suffix" />
                    </div>
                    @if (isNew()) {
                      <div class="form-field">
                        <label for="p-price">{{ 'catalog.products.price' | transloco }}</label>
                        <app-money-input
                          inputId="p-price"
                          formControlName="price"
                          data-testid="product-price"
                        />
                        <app-field-error [control]="form.controls.price" />
                      </div>
                      <div class="form-field">
                        <label for="p-cost">{{ 'catalog.products.cost' | transloco }}</label>
                        <app-money-input inputId="p-cost" formControlName="cost" />
                        <app-field-error [control]="form.controls.cost" />
                      </div>
                    }
                    <div class="form-field">
                      <label for="p-low">{{ 'catalog.products.lowStock' | transloco }}</label>
                      <p-inputnumber
                        inputId="p-low"
                        formControlName="low_stock_threshold"
                        [min]="0"
                        [maxFractionDigits]="3"
                        [useGrouping]="false"
                      />
                      <app-field-error [control]="form.controls.low_stock_threshold" />
                    </div>
                  </div>

                  <h2>{{ 'catalog.products.barcodes' | transloco }}</h2>
                  <div formArrayName="barcodes" class="barcodes" data-testid="barcodes">
                    @for (g of barcodes.controls; track g; let i = $index) {
                      <div class="barcode-row" [formGroupName]="i">
                        <div class="barcode-row__fields">
                          <input
                            pInputText
                            formControlName="code"
                            inputmode="numeric"
                            maxlength="64"
                            [attr.aria-label]="'catalog.products.barcode' | transloco"
                            [attr.data-testid]="'barcode-code-' + i"
                            [placeholder]="'catalog.products.barcodePlaceholder' | transloco"
                            class="barcode-code"
                          />
                          <p-select
                            formControlName="symbology"
                            [ariaLabel]="'catalog.products.symbology' | transloco"
                            [options]="symbologies"
                            appendTo="body"
                            [attr.data-testid]="'barcode-symbology-' + i"
                            (onChange)="manual.add(g)"
                            class="barcode-sym"
                          />
                          @if (!readOnly()) {
                            <p-button
                              type="button"
                              icon="pi pi-times"
                              [text]="true"
                              severity="danger"
                              [ariaLabel]="'common.remove' | transloco"
                              (onClick)="removeBarcode(i)"
                            />
                          }
                        </div>
                        @if (barcodeMessage(g.controls.code); as m) {
                          <small
                            class="field-error"
                            role="alert"
                            [attr.data-testid]="'barcode-error-' + i"
                            >{{ m }}</small
                          >
                        }
                      </div>
                    }
                  </div>
                  @if (!readOnly()) {
                    <div>
                      <p-button
                        type="button"
                        icon="pi pi-plus"
                        severity="secondary"
                        [outlined]="true"
                        size="small"
                        [label]="'catalog.products.addBarcode' | transloco"
                        data-testid="barcode-add"
                        (onClick)="addBarcode()"
                      />
                    </div>
                  }
                }

                @if (!readOnly()) {
                  <div class="actions">
                    <p-button
                      type="submit"
                      [label]="'common.save' | transloco"
                      [loading]="busy()"
                      [disabled]="modifiersBusy()"
                      data-testid="product-save"
                    />
                  </div>
                }
              </div>
            </p-fluid>
          </form>
          @if (variantsSync() === 'failed') {
            <p-message severity="warn" data-testid="variants-sync-failed">
              <span>{{ 'catalog.variants.syncFailed' | transloco }} {{ syncError() }}</span>
              <p-button
                [label]="'catalog.variants.retry' | transloco"
                [text]="true"
                size="small"
                (onClick)="reloadVariants()"
                data-testid="variants-sync-retry"
              />
            </p-message>
          }
          @if (product(); as p) {
            <app-product-variants-card
              [product]="p"
              [canUpdate]="canUpdate()"
              [canCreate]="canCreateVariant()"
              [(selected)]="selectedVariantId"
              [locked]="variantsSync() !== 'ok'"
              (productChanged)="refreshVariants($event)"
              (variantChanged)="reloadVariants()"
              (stale)="reload()"
            />
            <app-product-modifiers-card
              [product]="p"
              [canUpdate]="canUpdate()"
              [locked]="busy()"
              (busyChange)="modifiersBusy.set($event)"
              (productChanged)="onModifiersChanged($event)"
            />
          }
        </div>

        @if (product(); as p) {
          <aside class="aside">
            @if (p.image_asset_id) {
              <section class="panel image-card">
                @if (p.image_asset_id | authImage; as src) {
                  <img [src]="src" [alt]="p.name" />
                }
                <small class="field-hint">{{ 'catalog.products.imageNote' | transloco }}</small>
              </section>
            }
            <app-product-price-card
              [product]="p"
              [variant]="selectedVariant()"
              [label]="selectedLabel()"
              [canChange]="canChangePrice()"
              (changed)="onPriceChanged($event)"
              (stale)="reload()"
            />
            <app-effective-tax-card [productId]="p.id" [refreshKey]="p.updated_at + p.version" />
          </aside>
        }
      </div>
    }
  `,
  styles: `
    .layout {
      display: grid;
      gap: 1rem;
      grid-template-columns: minmax(0, 1fr);
      align-items: start;
    }
    @media (min-width: 1100px) {
      .layout {
        grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
      }
    }
    .main {
      display: flex;
      flex-direction: column;
      gap: 1rem;
      min-width: 0;
    }
    .aside {
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }
    h2 {
      margin: 0.5rem 0 0;
      font-size: 1.125rem;
    }
    .switches {
      display: grid;
      gap: 0.75rem;
      grid-template-columns: 1fr;
    }
    @media (min-width: 768px) {
      .switches {
        grid-template-columns: 1fr 1fr;
      }
    }
    .switch-row {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }
    .barcodes {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }
    .barcode-row__fields {
      display: flex;
      gap: 0.5rem;
      align-items: center;
    }
    .barcode-code {
      flex: 1;
      min-width: 0;
    }
    .barcode-sym {
      width: 9rem;
      flex: none;
    }
    .field-error {
      color: var(--app-danger-text);
      display: block;
      margin-top: 0.25rem;
    }
    .image-card img {
      max-width: 100%;
      max-height: 14rem;
      object-fit: contain;
      display: block;
      margin: 0 auto 0.5rem;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
    }
  `,
})
export class ProductFormPage implements OnInit {
  private readonly api = inject(ProductsApi);
  private readonly categoriesApi = inject(CategoriesApi);
  private readonly taxes = inject(TaxesApi);
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Route param `:id` (bound by `withComponentInputBinding`); undefined on `/catalog/products/new`. */
  readonly id = input<string>();

  protected readonly symbologies = [...BARCODE_SYMBOLOGIES];
  protected readonly uoms = [...WEIGHT_UOMS];
  /** Barcode rows whose symbology the user picked by hand (no auto-detection afterwards). */
  protected readonly manual = new WeakSet<object>();

  protected readonly product = signal<Product | null>(null);
  protected readonly categories = signal<Category[]>([]);
  protected readonly profiles = signal<TaxProfile[]>([]);
  protected readonly ready = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** A modifier assignment is in flight: the form does not save until it settles (and vice versa). */
  protected readonly modifiersBusy = signal(false);

  protected readonly isNew = computed(() => !this.id());
  protected readonly canUpdate = computed(() =>
    this.isNew()
      ? this.auth.hasPermission('catalog.products.create')
      : this.auth.hasPermission('catalog.products.update'),
  );
  protected readonly readOnly = computed(() => !this.canUpdate());
  protected readonly canCreateVariant = computed(() =>
    this.auth.hasPermission('catalog.products.create'),
  );
  /** With option axes the variants (the default one included) are edited in the variants card. */
  protected readonly hasOptions = computed(() => (this.product()?.options ?? []).length > 0);
  /** The variant whose price the price card shows; null means the default one. */
  protected readonly selectedVariantId = signal<string | null>(null);
  /** Whether the product shown reflects the last variant change (the card acts only on reconciled rows). */
  protected readonly variantsSync = signal<'ok' | 'loading' | 'failed'>('ok');
  /** Why the read-back after a variant change failed; kept apart from the product's own save errors. */
  protected readonly syncError = signal<string | null>(null);
  /**
   * Only the latest product read applies (reads are not cancelled): an earlier one never overwrites a later read,
   * nor a snapshot installed from a write response (installing one advances the counter too).
   */
  private productRead = 0;
  /** The default variant the barcode rows belong to: a draft is never sent for another one. */
  private formVariantId: string | null = null;
  protected readonly selectedVariant = computed(() => {
    const p = this.product();
    if (!p) return null;
    return (p.variants ?? []).find((v) => v.id === this.selectedVariantId()) ?? p.variant;
  });
  protected readonly selectedLabel = computed(() => {
    const p = this.product();
    const v = this.selectedVariant();
    return p && v && (p.variants ?? []).length > 1 ? variantLabel(v, p.options ?? []) : null;
  });
  protected readonly canChangePrice = computed(() =>
    this.auth.hasPermission('catalog.prices.update'),
  );
  protected readonly profilesAvailable = computed(() =>
    this.auth.hasPermission('settings.taxes.manage'),
  );
  protected readonly sellByOptions = computed(() =>
    (['UNIT', 'WEIGHT'] as const).map((value) => ({
      value,
      label: this.i18n.translate(`catalog.products.sellByOptions.${value}`),
    })),
  );

  /** Stable client ids: a retried create is idempotent (same product id). */
  private readonly newProductId = uuid7();
  private readonly newVariantId = uuid7();

  protected readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    description: new FormControl('', { nonNullable: true }),
    brand: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(100)] }),
    category_id: new FormControl<string | null>(null),
    tax_profile_id: new FormControl<string | null>(null),
    track_stock: new FormControl(true, { nonNullable: true }),
    sell_by: new FormControl<SellBy>('UNIT', { nonNullable: true }),
    uom: new FormControl('unit', { nonNullable: true }),
    allow_zero_price: new FormControl(false, { nonNullable: true }),
    allow_negative_stock: new FormControl(false, { nonNullable: true }),
    no_discount: new FormControl(false, { nonNullable: true }),
    sku: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(64)] }),
    name_suffix: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(100)],
    }),
    price: new FormControl<string | null>(null),
    cost: new FormControl<string | null>(null),
    low_stock_threshold: new FormControl<number | null>(null),
    barcodes: new FormArray<BarcodeGroup>([]),
  });

  protected get barcodes(): FormArray<BarcodeGroup> {
    return this.form.controls.barcodes;
  }

  ngOnInit(): void {
    void this.load();
  }

  protected async load(): Promise<void> {
    try {
      const [categories, profiles] = await Promise.all([
        firstValueFrom(this.categoriesApi.list()).catch(() => [] as Category[]),
        this.profilesAvailable()
          ? firstValueFrom(this.taxes.profiles()).catch(() => [] as TaxProfile[])
          : Promise.resolve([] as TaxProfile[]),
      ]);
      this.categories.set(categories);
      this.profiles.set(profiles.filter((p) => p.status === 'ACTIVE'));
      const id = this.id();
      if (id) {
        const p = await firstValueFrom(this.api.get(id));
        this.applyProduct(p);
      } else {
        this.form.controls.price.addValidators(Validators.required);
        this.form.controls.price.updateValueAndValidity();
      }
      if (this.readOnly()) this.form.disable();
      this.ready.set(true);
    } catch (e) {
      this.loadError.set(apiErrorMessage(this.i18n, e));
    }
  }

  protected async reload(): Promise<void> {
    const id = this.id();
    if (!id) return;
    try {
      const p = await this.readProduct(id);
      if (p) this.applyProduct(p);
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
      // This read may have superseded a pending variant read-back: it then fails that read-back too.
      if (this.variantsSync() !== 'ok') this.failVariantsSync(e);
    }
  }

  /** A fresh product snapshot (read or write response) is shown: older reads are discarded, variant rows unlock. */
  private markVariantsSynced(): void {
    this.productRead++;
    this.variantsSync.set('ok');
    this.syncError.set(null);
  }

  /** The variant rows stay locked, with a retry. */
  private failVariantsSync(e: unknown): void {
    this.variantsSync.set('failed');
    this.syncError.set(apiErrorMessage(this.i18n, e));
  }

  /**
   * Reads the product back; resolves `null` (and swallows a failure) when a later read started meanwhile, so only
   * the latest read updates the product and the variants' sync state.
   */
  private async readProduct(id: string): Promise<Product | null> {
    const read = ++this.productRead;
    try {
      const p = await firstValueFrom(this.api.get(id));
      return read === this.productRead ? p : null;
    } catch (e) {
      if (read === this.productRead) throw e;
      return null;
    }
  }

  private applyProduct(p: Product): void {
    this.product.set(p);
    this.markVariantsSynced();
    this.formVariantId = p.variant.id;
    const v = toFormValue(p);
    this.barcodes.clear();
    v.barcodes.forEach((b) => this.addBarcode(b.code, b.symbology, true));
    const { barcodes: _barcodes, ...rest } = v;
    this.form.patchValue(rest);
    this.form.markAsPristine();
    this.form.markAsUntouched();
  }

  protected addBarcode(code = '', symbology: BarcodeSymbology = 'EAN13', manual = false): void {
    const group: BarcodeGroup = new FormGroup({
      code: new FormControl(code, { nonNullable: true, validators: [barcodeValidator] }),
      symbology: new FormControl<BarcodeSymbology>(symbology, { nonNullable: true }),
    });
    if (manual) this.manual.add(group);
    group.controls.symbology.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => group.controls.code.updateValueAndValidity({ emitEvent: false }));
    group.controls.code.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((c) => {
      if (this.manual.has(group)) return;
      const detected = detectSymbology(c.trim());
      if (detected !== group.controls.symbology.value) {
        group.controls.symbology.setValue(detected, { emitEvent: false });
        group.controls.code.updateValueAndValidity({ emitEvent: false });
      }
    });
    this.barcodes.push(group);
  }

  protected removeBarcode(i: number): void {
    this.barcodes.removeAt(i);
    // removeAt leaves the array pristine: mark it (and the form) dirty so a refresh does not bring the row back.
    this.barcodes.markAsDirty();
  }

  protected onSellByChange(value: SellBy): void {
    const uom = this.form.controls.uom;
    const next = effectiveUom(value, uom.value);
    if (next === uom.value) return;
    uom.setValue(next);
    // Changed for the user, so it counts as their edit: a refresh must not set it back apart from `sell_by`.
    uom.markAsDirty();
  }

  /** Client-side format/check-digit errors and the server errors pinned to a barcode row. */
  protected barcodeMessage(c: AbstractControl): string | null {
    const e = c.errors;
    if (!e || !(c.touched || c.dirty)) return null;
    if (e['serverCode'] === 'BARCODE_TAKEN')
      return this.i18n.translate('catalog.products.barcodeTakenBy', { sku: e['sku'] ?? '?' });
    if (e['server'])
      return this.i18n.translate('apiErrors.' + String(e['serverCode'])) || String(e['server']);
    if (e['barcode'] === 'checksum')
      return this.i18n.translate('apiErrors.BARCODE_CHECKSUM_INVALID');
    if (e['barcode']) return this.i18n.translate('catalog.products.barcodeFormat');
    return null;
  }

  private pinBarcodeError(e: {
    code?: string;
    message: string;
    extra: <T>(k: string) => T | undefined;
  }): boolean {
    if (e.code !== 'BARCODE_TAKEN' && e.code !== 'BARCODE_CHECKSUM_INVALID') return false;
    const code = e.extra<string>('barcode');
    const rows = this.barcodes.controls;
    const row = rows.find((g) => g.controls.code.value.trim() === code) ?? rows[0];
    if (!row) return false;
    const control = row.controls.code;
    control.markAsTouched();
    control.setErrors({
      ...(control.errors ?? {}),
      server: e.message,
      serverCode: e.code,
      sku: e.extra<string>('sku'),
    });
    const sub = control.valueChanges.subscribe(() => {
      sub.unsubscribe();
      control.updateValueAndValidity({ emitEvent: false });
    });
    return true;
  }

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy() || this.modifiersBusy() || this.readOnly()) return;
    const value = this.form.getRawValue() as ProductFormValue;
    this.busy.set(true);
    this.error.set(null);
    try {
      const existing = this.product();
      if (!existing) {
        const created = await firstValueFrom(
          this.api.create(
            toCreateRequest(value, { productId: this.newProductId, variantId: this.newVariantId }),
          ),
        );
        this.toast.add({
          severity: 'success',
          summary: this.i18n.translate('admin.common.saved'),
          life: 3000,
        });
        await this.router.navigate(['/catalog/products', created.id], { replaceUrl: true });
        return;
      }
      const body = toUpdateRequest(value, existing);
      if (!body) {
        this.toast.add({
          severity: 'info',
          summary: this.i18n.translate('admin.common.noChanges'),
          life: 3000,
        });
        return;
      }
      // PATCH uses the PRODUCT version; prices are changed through the price card.
      const updated = await firstValueFrom(this.api.update(existing.id, body, existing.version));
      this.applyProduct(updated);
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('admin.common.saved'),
        life: 3000,
      });
    } catch (e) {
      if (isApiError(e) && this.pinBarcodeError(e)) return;
      const r = mapSaveError(this.form, e, this.i18n, {
        SKU_TAKEN: 'sku',
        ZERO_PRICE_NOT_ALLOWED: 'price',
      });
      this.error.set(r.banner);
      if (r.stale) void this.reload();
    } finally {
      this.busy.set(false);
    }
  }

  /** The price card saved: refresh the product (new variant/product versions) without touching unsaved form edits. */
  protected async onPriceChanged(variant: Variant): Promise<void> {
    const p = this.product();
    if (p) this.product.set(withVariant(p, variant));
    // This read may supersede a pending variant reconciliation: it then settles that reconciliation too.
    try {
      const fresh = await this.readProduct(this.id() as string);
      if (!fresh) return;
      if (this.variantsSync() === 'ok') this.product.set(fresh);
      else this.refreshVariants(fresh);
    } catch (e) {
      /* keep the optimistic copy; variant rows still awaiting their read stay locked, with the retry */
      if (this.variantsSync() !== 'ok') this.failVariantsSync(e);
    }
  }

  /**
   * The variants card changed the product. Product fields keep their unsaved edits; the default variant's fields are
   * taken from the server, since a variant edit, a new default or new options may have changed them.
   */
  protected refreshVariants(p: Product): void {
    this.product.set(p);
    this.markVariantsSynced();
    const v = toFormValue(p);
    // The product fields the user did not touch follow the new snapshot too (its version is the one the next save sends).
    this.hydratePristine(p);
    this.form.patchValue({
      sku: v.sku,
      name_suffix: v.name_suffix,
      low_stock_threshold: v.low_stock_threshold,
    });
    for (const c of ['sku', 'name_suffix', 'low_stock_threshold'] as const)
      this.form.controls[c].markAsPristine();
  }

  /**
   * A variant changed: its row stays locked until the product is read back. A failed read keeps it locked and offers
   * a retry, which keeps the unsaved product fields.
   */
  protected async reloadVariants(): Promise<void> {
    this.variantsSync.set('loading');
    try {
      const p = await this.readProduct(this.id() as string);
      if (p) this.refreshVariants(p);
    } catch (e) {
      this.failVariantsSync(e);
    }
  }

  /**
   * The modifiers card saved and returned the product, with a new version. Fields the user did not touch take the
   * server's values, so a later save does not send stale values as changes under that version; edited fields stay.
   */
  protected onModifiersChanged(p: Product): void {
    this.product.set(p);
    this.hydratePristine(p);
    // Any read started before this answer is older: it must not bring the old groups back. A variant read-back that
    // was pending is started again, so the variant rows do not stay locked.
    if (this.variantsSync() === 'ok') this.productRead++;
    else void this.reloadVariants();
  }

  /**
   * Fields the user did not touch take the values of `p`; edited ones stay. The barcodes are one list on the wire, so
   * they are rebuilt only when none was edited, added or removed.
   */
  private hydratePristine(p: Product): void {
    const { barcodes, ...rest } = toFormValue(p);
    for (const [key, value] of Object.entries(rest)) {
      const c = this.form.get(key);
      if (c && c.pristine) c.setValue(value as never, { emitEvent: false });
    }
    // Another variant became the default: the rows edited for the previous one do not apply to it.
    const otherVariant = p.variant.id !== this.formVariantId;
    this.formVariantId = p.variant.id;
    if (this.barcodes.pristine || otherVariant) {
      this.barcodes.clear();
      barcodes.forEach((b) => this.addBarcode(b.code, b.symbology, true));
      this.barcodes.markAsPristine();
    }
  }

  protected async toggleArchive(): Promise<void> {
    const p = this.product();
    if (!p) return;
    try {
      this.applyProduct(
        await firstValueFrom(
          p.status === 'ACTIVE' ? this.api.archive(p.id) : this.api.restore(p.id),
        ),
      );
    } catch (e) {
      this.toast.add({ severity: 'error', summary: apiErrorMessage(this.i18n, e), life: 6000 });
    }
  }
}

/** The product with one of its variants replaced (the default one too when it is that variant). */
function withVariant(p: Product, v: Variant): Product {
  const merge = (x: Variant): Variant => (x.id === v.id ? { ...x, ...v } : x);
  return { ...p, variant: merge(p.variant), variants: p.variants?.map(merge) };
}
