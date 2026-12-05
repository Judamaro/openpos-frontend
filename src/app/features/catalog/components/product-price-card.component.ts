// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { FluidModule } from 'primeng/fluid';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { firstValueFrom } from 'rxjs';
import { OverrideService } from '@core/override/override.service';
import { BusinessSettingsStore } from '@core/settings/business-settings.store';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { CursorList } from '@shared/state/cursor-list';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { MoneyInputComponent } from '@shared/ui/money-input/money-input.component';
import { PriceHistoryEntry, Product, Variant } from '../data/models';
import { ProductsApi } from '../data/products.api';
import { mapSaveError } from '../data/save-error';

/**
 * "Precio" card of the product detail: price/cost of one variant (the default one unless `variant` is given), the
 * change-price dialog and the price history.
 */
@Component({
  selector: 'app-product-price-card',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    FluidModule,
    InputTextModule,
    MessageModule,
    TableModule,
    DateTzPipe,
    MoneyPipe,
    FieldErrorComponent,
    MoneyInputComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel" data-testid="price-card">
      <div class="head">
        <h2>
          {{ 'catalog.price.title' | transloco }}
          @if (label()) {
            <small class="variant-label" data-testid="price-variant">· {{ label() }}</small>
          }
        </h2>
        @if (canChange()) {
          <p-button
            icon="pi pi-dollar"
            size="small"
            [label]="'catalog.price.change' | transloco"
            data-testid="price-change"
            (onClick)="openDialog()"
          />
        }
      </div>
      <dl class="kv">
        <div>
          <dt>{{ 'catalog.price.price' | transloco }}</dt>
          <dd class="big" data-testid="price-current">{{ current().price | money }}</dd>
        </div>
        <div>
          <dt>{{ 'catalog.price.cost' | transloco }}</dt>
          <dd>{{ current().cost | money }}</dd>
        </div>
      </dl>
      <small class="field-hint">
        {{
          (settings.pricesIncludeTax() ? 'catalog.price.includesTax' : 'catalog.price.excludesTax')
            | transloco
        }}
      </small>

      <h3>{{ 'catalog.price.history' | transloco }}</h3>
      <p-table
        [value]="history.items()"
        dataKey="id"
        styleClass="stack-table"
        [loading]="history.loading()"
      >
        <ng-template #header>
          <tr>
            <th>{{ 'catalog.price.when' | transloco }}</th>
            <th class="num">{{ 'catalog.price.oldPrice' | transloco }}</th>
            <th class="num">{{ 'catalog.price.newPrice' | transloco }}</th>
            <th class="num">{{ 'catalog.price.newCost' | transloco }}</th>
            <th>{{ 'catalog.price.reason' | transloco }}</th>
          </tr>
        </ng-template>
        <ng-template #body let-h>
          <tr>
            <td [attr.data-label]="'catalog.price.when' | transloco">
              {{ h.changed_at | dateTz }}
            </td>
            <td class="num" [attr.data-label]="'catalog.price.oldPrice' | transloco">
              {{ h.old_price | money }}
            </td>
            <td class="num" [attr.data-label]="'catalog.price.newPrice' | transloco">
              {{ h.new_price | money }}
            </td>
            <td class="num" [attr.data-label]="'catalog.price.newCost' | transloco">
              {{ h.new_cost | money }}
            </td>
            <td [attr.data-label]="'catalog.price.reason' | transloco">{{ h.reason || '—' }}</td>
          </tr>
        </ng-template>
        <ng-template #emptymessage
          ><tr>
            <td colspan="100" class="table-empty">
              @if (!history.loading()) {
                <p class="field-hint">{{ 'catalog.price.noHistory' | transloco }}</p>
              }
            </td>
          </tr></ng-template
        >
      </p-table>
      @if (history.hasMore()) {
        <div class="more">
          <p-button
            severity="secondary"
            [outlined]="true"
            size="small"
            [label]="'common.loadMore' | transloco"
            [loading]="history.loading()"
            (onClick)="history.loadMore()"
          />
        </div>
      }
    </section>

    <p-dialog
      [(visible)]="dialogOpen"
      [modal]="true"
      [header]="'catalog.price.change' | transloco"
      [style]="{ width: '30rem' }"
      [breakpoints]="breakpoints"
      [closable]="!busy()"
      [closeOnEscape]="!busy()"
    >
      <p-fluid>
        <form [formGroup]="form" (ngSubmit)="submit()" class="form-stack" novalidate>
          @if (error()) {
            <p-message severity="error" data-testid="price-error">{{ error() }}</p-message>
          }
          <div class="form-field">
            <label for="chg-price">{{ 'catalog.price.newPrice' | transloco }}</label>
            <app-money-input inputId="chg-price" formControlName="price" />
            <app-field-error [control]="form.controls.price" />
          </div>
          <div class="form-field">
            <label for="chg-cost">{{ 'catalog.price.newCostOptional' | transloco }}</label>
            <app-money-input inputId="chg-cost" formControlName="cost" />
            <app-field-error [control]="form.controls.cost" />
          </div>
          <div class="form-field">
            <label for="chg-reason">{{ 'catalog.price.reason' | transloco }}</label>
            <input pInputText id="chg-reason" formControlName="reason" maxlength="200" />
          </div>
          <div class="actions">
            <span class="spacer"></span>
            <p-button
              type="button"
              severity="secondary"
              [outlined]="true"
              [label]="'common.cancel' | transloco"
              [disabled]="busy()"
              (onClick)="dialogOpen.set(false)"
            />
            <p-button
              type="submit"
              [label]="'common.save' | transloco"
              [loading]="busy()"
              [disabled]="staleRecord()"
              data-testid="price-save"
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
      gap: 0.5rem;
    }
    h2,
    h3 {
      margin: 0 0 0.5rem;
      font-size: 1.125rem;
    }
    h3 {
      margin-top: 1.25rem;
      font-size: 1rem;
    }
    .variant-label {
      color: var(--p-text-muted-color);
      font-weight: 400;
    }
    .kv {
      display: flex;
      flex-wrap: wrap;
      gap: 2rem;
      margin: 0.5rem 0;
    }
    .kv dt {
      color: var(--p-text-muted-color);
    }
    .kv dd {
      margin: 0;
      font-variant-numeric: tabular-nums;
    }
    .big {
      font-size: 1.5rem;
      font-weight: 600;
    }
    .num {
      text-align: right;
    }
    .more {
      display: flex;
      justify-content: center;
      padding-top: 0.75rem;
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
export class ProductPriceCardComponent {
  private readonly api = inject(ProductsApi);
  private readonly overrides = inject(OverrideService);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);
  protected readonly settings = inject(BusinessSettingsStore);

  readonly product = input.required<Product>();
  /** The variant shown; defaults to the product's default variant. */
  readonly variant = input<Variant | null>(null);
  /** Shown next to the title when the product has several variants. */
  readonly label = input<string | null>(null);
  readonly canChange = input(false);
  /** The price changed (new variant with its fresh version). */
  readonly changed = output<Variant>();
  /** The variant version moved under us: the parent reloads the product. */
  readonly stale = output<void>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly dialogOpen = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** The variant changed on the server: this opening cannot save; it has to be reopened on the reloaded variant. */
  protected readonly staleRecord = signal(false);
  protected readonly current = computed(() => this.variant() ?? this.product().variant);
  /** The variant the open dialog edits: the save goes to it even if another one is selected meanwhile. */
  private editing: Variant | null = null;
  protected readonly history = new CursorList<PriceHistoryEntry>((cursor) =>
    this.api.priceHistory(this.current().id, cursor),
  );

  protected readonly form = new FormGroup({
    price: new FormControl<string | null>(null, { validators: [Validators.required] }),
    cost: new FormControl<string | null>(null),
    reason: new FormControl('', { nonNullable: true }),
  });

  constructor() {
    // Reload the history when another variant is shown or its price/cost changed (new variant version).
    effect(() => {
      void this.current().id;
      void this.current().version;
      this.history.reset();
    });
  }

  protected openDialog(): void {
    const v = this.current();
    this.editing = v;
    this.error.set(null);
    this.staleRecord.set(false);
    this.form.reset({ price: v.price, cost: v.cost, reason: '' });
    this.dialogOpen.set(true);
  }

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy() || this.staleRecord()) return;
    const v = this.form.getRawValue();
    const variant = this.editing;
    if (!variant) return;
    const body = {
      price: v.price as string,
      cost: v.cost && v.cost !== variant.cost ? v.cost : null,
      reason: v.reason.trim() || null,
    };
    this.busy.set(true);
    this.error.set(null);
    try {
      // `If-Match` carries the VARIANT version, not the product's; wrapped for a supervisor override.
      const updated = await firstValueFrom(
        this.overrides.run(
          (token) => this.api.changePrice(variant.id, body, variant.version, token),
          {
            permission: 'catalog.prices.update',
          },
        ),
      );
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('catalog.price.changed'),
        life: 3000,
      });
      this.dialogOpen.set(false);
      this.changed.emit(updated);
    } catch (e) {
      const r = mapSaveError(this.form, e, this.i18n, { ZERO_PRICE_NOT_ALLOWED: 'price' });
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
