// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { FluidModule } from 'primeng/fluid';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { TooltipModule } from 'primeng/tooltip';
import { firstValueFrom } from 'rxjs';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { MoneyInputComponent } from '@shared/ui/money-input/money-input.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { Product, Variant } from '../data/models';
import { ProductsApi } from '../data/products.api';
import { mapSaveError } from '../data/save-error';
import {
  MAX_VARIANTS,
  missingCombinations,
  sortVariants,
  variantLabel,
} from '../data/variant-options';
import { ProductOptionsDialogComponent } from './product-options-dialog.component';
import { VariantDialogComponent } from './variant-dialog.component';

/**
 * CAT-02 "Variantes" card of the product detail: the option axes, the variants (select one to see and change its
 * price), add / generate / edit, archive / restore and make default.
 */
@Component({
  selector: 'app-product-variants-card',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    FluidModule,
    MessageModule,
    TableModule,
    TagModule,
    TooltipModule,
    FieldErrorComponent,
    MoneyInputComponent,
    MoneyPipe,
    StatusTagComponent,
    ProductOptionsDialogComponent,
    VariantDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel" data-testid="variants-card">
      <div class="head">
        <h2>{{ 'catalog.variants.title' | transloco }}</h2>
        @if (canUpdate()) {
          <div class="head__actions">
            <p-button
              icon="pi pi-sliders-h"
              size="small"
              severity="secondary"
              [outlined]="true"
              [label]="'catalog.variants.editOptions' | transloco"
              [disabled]="locked()"
              data-testid="variants-options"
              (onClick)="optionsOpen.set(true)"
            />
            @if (options().length && canCreate()) {
              @if (missing() > 0) {
                <p-button
                  icon="pi pi-th-large"
                  size="small"
                  severity="secondary"
                  [outlined]="true"
                  [label]="'catalog.variants.generate' | transloco: { n: missing() }"
                  [disabled]="atLimit() || locked()"
                  data-testid="variants-generate"
                  (onClick)="openGenerate()"
                />
              }
              <p-button
                icon="pi pi-plus"
                size="small"
                [label]="'catalog.variants.add' | transloco"
                [disabled]="atLimit() || locked()"
                data-testid="variants-add"
                (onClick)="openVariant(null)"
              />
            }
          </div>
        }
      </div>

      @if (options().length) {
        <ul class="axes">
          @for (o of options(); track o.id) {
            <li>
              <strong>{{ o.name }}:</strong>
              @for (v of o.values; track v.id; let last = $last) {
                {{ v.value }}{{ last ? '' : ', ' }}
              }
            </li>
          }
        </ul>
      } @else {
        <p class="field-hint">{{ 'catalog.variants.noOptions' | transloco }}</p>
      }
      @if (atLimit()) {
        <p-message severity="warn">{{
          'catalog.variants.limit' | transloco: { n: maxVariants }
        }}</p-message>
      }

      <p-table
        [value]="rows()"
        dataKey="id"
        styleClass="stack-table"
        selectionMode="single"
        [selection]="selectedRow()"
        (selectionChange)="select($event)"
        data-testid="variants-table"
      >
        <ng-template #header>
          <tr>
            <th>{{ 'catalog.variants.variant' | transloco }}</th>
            <th>{{ 'catalog.products.sku' | transloco }}</th>
            <th class="num">{{ 'catalog.products.price' | transloco }}</th>
            <th>{{ 'catalog.products.status' | transloco }}</th>
            @if (canUpdate()) {
              <th>
                <span class="sr-only">{{ 'common.actions' | transloco }}</span>
              </th>
            }
          </tr>
        </ng-template>
        <ng-template #body let-v>
          <tr [pSelectableRow]="v" [attr.data-testid]="'variant-row-' + v.sku">
            <td [attr.data-label]="'catalog.variants.variant' | transloco">
              {{ label(v) }}
              @if (v.is_default) {
                <p-tag
                  severity="info"
                  [value]="'catalog.variants.default' | transloco"
                  styleClass="default-tag"
                />
              }
            </td>
            <td [attr.data-label]="'catalog.products.sku' | transloco">{{ v.sku }}</td>
            <td class="num" [attr.data-label]="'catalog.products.price' | transloco">
              {{ v.price | money }}
            </td>
            <td [attr.data-label]="'catalog.products.status' | transloco">
              <app-status-tag
                [status]="v.status"
                [label]="'catalog.status.' + v.status | transloco"
              />
            </td>
            @if (canUpdate()) {
              <td class="row-actions">
                <p-button
                  icon="pi pi-pencil"
                  [text]="true"
                  size="small"
                  [ariaLabel]="'common.edit' | transloco"
                  [pTooltip]="'common.edit' | transloco"
                  [disabled]="locked()"
                  (onClick)="$event.stopPropagation(); openVariant(v)"
                />
                @if (!v.is_default && v.status === 'ACTIVE') {
                  <p-button
                    icon="pi pi-star"
                    [text]="true"
                    size="small"
                    [ariaLabel]="'catalog.variants.makeDefault' | transloco"
                    [pTooltip]="'catalog.variants.makeDefault' | transloco"
                    [attr.data-testid]="'variant-default-' + v.sku"
                    [disabled]="locked()"
                    (onClick)="$event.stopPropagation(); run(v, 'default')"
                  />
                }
                @if (!v.is_default) {
                  <p-button
                    [icon]="v.status === 'ACTIVE' ? 'pi pi-inbox' : 'pi pi-replay'"
                    [text]="true"
                    size="small"
                    [ariaLabel]="
                      (v.status === 'ACTIVE'
                        ? 'catalog.products.archive'
                        : 'catalog.products.restore'
                      ) | transloco
                    "
                    [pTooltip]="
                      (v.status === 'ACTIVE'
                        ? 'catalog.products.archive'
                        : 'catalog.products.restore'
                      ) | transloco
                    "
                    [attr.data-testid]="'variant-archive-' + v.sku"
                    [disabled]="locked()"
                    (onClick)="
                      $event.stopPropagation();
                      run(v, v.status === 'ACTIVE' ? 'archive' : 'restore')
                    "
                  />
                }
              </td>
            }
          </tr>
        </ng-template>
      </p-table>
      @if (rows().length > 1) {
        <small class="field-hint">{{ 'catalog.variants.selectHint' | transloco }}</small>
      }
    </section>

    <app-product-options-dialog
      [(visible)]="optionsOpen"
      [product]="product()"
      (saved)="productChanged.emit($event)"
      (stale)="stale.emit()"
    />
    <app-variant-dialog
      [(visible)]="variantOpen"
      [product]="product()"
      [variant]="editing()"
      (saved)="onVariantSaved($event)"
      (stale)="stale.emit()"
    />

    <p-dialog
      [(visible)]="generateOpen"
      [modal]="true"
      [header]="'catalog.variants.generate' | transloco: { n: missing() }"
      [style]="{ width: '28rem' }"
      [breakpoints]="breakpoints"
      [closable]="!busy()"
      [closeOnEscape]="!busy()"
    >
      <p-fluid>
        <form [formGroup]="generateForm" (ngSubmit)="generate()" class="form-stack" novalidate>
          <p class="field-hint">{{ 'catalog.variants.generateHint' | transloco }}</p>
          @if (generateError()) {
            <p-message severity="error">{{ generateError() }}</p-message>
          }
          <div class="form-field">
            <label for="gen-price">{{ 'catalog.products.price' | transloco }}</label>
            <app-money-input inputId="gen-price" formControlName="price" />
            <app-field-error [control]="generateForm.controls.price" />
          </div>
          <div class="form-field">
            <label for="gen-cost">{{ 'catalog.products.cost' | transloco }}</label>
            <app-money-input inputId="gen-cost" formControlName="cost" />
          </div>
          <div class="actions">
            <span class="spacer"></span>
            <p-button
              type="button"
              severity="secondary"
              [outlined]="true"
              [label]="'common.cancel' | transloco"
              [disabled]="busy()"
              (onClick)="generateOpen.set(false)"
            />
            <p-button
              type="submit"
              [label]="'common.create' | transloco"
              [loading]="busy()"
              data-testid="variants-generate-save"
            />
          </div>
        </form>
      </p-fluid>
    </p-dialog>
  `,
  styles: `
    .head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .head__actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    h2 {
      margin: 0 0 0.5rem;
      font-size: 1.125rem;
    }
    .axes {
      margin: 0.25rem 0 0.75rem;
      padding-left: 1.25rem;
    }
    .num {
      text-align: right;
    }
    .row-actions {
      white-space: nowrap;
      text-align: right;
    }
    :host ::ng-deep .default-tag {
      margin-left: 0.5rem;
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
export class ProductVariantsCardComponent {
  private readonly api = inject(ProductsApi);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  readonly product = input.required<Product>();
  readonly canUpdate = input(false);
  readonly canCreate = input(false);
  /**
   * The page has not reconciled the product after the last change (reload pending or failed): actions stay off so
   * no decision is taken on rows that may be out of date.
   */
  readonly locked = input(false);
  /** The variant whose price the page shows (two-way). */
  readonly selected = model<string | null>(null);
  /** The product changed (options set, variants generated): the parent replaces it. */
  readonly productChanged = output<Product>();
  /** A variant changed or was added: the parent reloads the product. */
  readonly variantChanged = output<Variant>();
  readonly stale = output<void>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly maxVariants = MAX_VARIANTS;
  protected readonly optionsOpen = signal(false);
  protected readonly variantOpen = signal(false);
  protected readonly generateOpen = signal(false);
  protected readonly editing = signal<Variant | null>(null);
  protected readonly busy = signal(false);
  protected readonly generateError = signal<string | null>(null);

  protected readonly options = computed(() =>
    [...(this.product().options ?? [])].sort((a, b) => a.position - b.position),
  );
  protected readonly rows = computed(() =>
    sortVariants(this.product().variants ?? [this.product().variant], this.options()),
  );
  protected readonly selectedRow = computed(
    () => this.rows().find((v) => v.id === this.selected()) ?? null,
  );
  protected readonly missing = computed(() =>
    missingCombinations(this.options(), this.product().variants ?? []),
  );
  protected readonly atLimit = computed(() => this.rows().length >= MAX_VARIANTS);

  protected readonly generateForm = new FormGroup({
    price: new FormControl<string | null>(null, Validators.required),
    cost: new FormControl<string | null>(null),
  });

  protected label(v: Variant): string {
    return variantLabel(v, this.options());
  }

  protected select(v: Variant | null): void {
    // A second click on the selected row keeps it (the price card always shows a variant).
    if (v) this.selected.set(v.id);
  }

  protected openVariant(v: Variant | null): void {
    this.editing.set(v);
    this.variantOpen.set(true);
  }

  protected onVariantSaved(v: Variant): void {
    this.toast.add({
      severity: 'success',
      summary: this.i18n.translate('admin.common.saved'),
      life: 3000,
    });
    this.variantChanged.emit(v);
  }

  protected openGenerate(): void {
    const d = this.product().variant;
    this.generateForm.reset({ price: d.price, cost: d.cost });
    this.generateError.set(null);
    this.generateOpen.set(true);
  }

  protected async generate(): Promise<void> {
    this.generateForm.markAllAsTouched();
    if (this.generateForm.invalid || this.busy()) return;
    const v = this.generateForm.getRawValue();
    this.busy.set(true);
    this.generateError.set(null);
    try {
      const updated = await firstValueFrom(
        this.api.generateVariants(this.product().id, { price: v.price as string, cost: v.cost }),
      );
      this.generateOpen.set(false);
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('catalog.variants.generated'),
        life: 3000,
      });
      this.productChanged.emit(updated);
    } catch (e) {
      this.generateError.set(
        mapSaveError(this.generateForm, e, this.i18n, { ZERO_PRICE_NOT_ALLOWED: 'price' }).banner,
      );
    } finally {
      this.busy.set(false);
    }
  }

  protected async run(v: Variant, action: 'archive' | 'restore' | 'default'): Promise<void> {
    if (this.busy() || this.locked()) return;
    this.busy.set(true);
    try {
      const call =
        action === 'archive'
          ? this.api.archiveVariant(v.id)
          : action === 'restore'
            ? this.api.restoreVariant(v.id)
            : this.api.makeDefaultVariant(v.id);
      this.variantChanged.emit(await firstValueFrom(call));
    } catch (e) {
      this.toast.add({ severity: 'error', summary: apiErrorMessage(this.i18n, e), life: 6000 });
    } finally {
      this.busy.set(false);
    }
  }
}
