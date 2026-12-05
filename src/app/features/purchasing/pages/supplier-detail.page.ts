// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { TooltipModule } from 'primeng/tooltip';
import { firstValueFrom } from 'rxjs';
import { isApiError, isTransientError } from '@core/api/problem';
import { loadAllPages } from '@core/api/pagination';
import { AuthStore } from '@core/auth/auth.store';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { CursorList } from '@shared/state/cursor-list';
import { ConfirmService } from '@shared/ui/confirm.service';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { VariantPickerComponent } from '@shared/ui/variant-picker/variant-picker.component';
import { VariantOption } from '@shared/ui/variant-picker/variant-search';
import { SupplierDialogComponent } from '../components/supplier-dialog.component';
import { Supplier, SupplierProduct, SupplierProductInput } from '../data/models';
import { SuppliersApi } from '../data/suppliers.api';

/** Longest supplier SKU the backend accepts. */
const SUPPLIER_SKU_MAX = 40;

/**
 * COM-01: a supplier's data (edit, activate/deactivate, delete) and the variants it sells, with the supplier's SKU,
 * the last cost received and whether it is the variant's preferred supplier.
 */
@Component({
  selector: 'app-supplier-detail-page',
  imports: [
    FormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    InputTextModule,
    MessageModule,
    TableModule,
    TooltipModule,
    DateTzPipe,
    EmptyStateComponent,
    MoneyPipe,
    PageHeaderComponent,
    StatusTagComponent,
    SupplierDialogComponent,
    VariantPickerComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (loadError(); as e) {
      <p-message severity="error" data-testid="supplier-load-error">
        <span>{{ e }}</span>
        @if (!supplier()) {
          <p-button
            [label]="'purchasing.suppliers.retry' | transloco"
            [text]="true"
            size="small"
            data-testid="supplier-retry"
            (onClick)="reload()"
          />
        }
      </p-message>
    }
    @if (supplier(); as s) {
      <app-page-header [title]="s.name" [subtitle]="s.code ?? ''">
        <app-status-tag
          [status]="s.status"
          [label]="'purchasing.suppliers.statuses.' + s.status | transloco"
        />
        <p-button
          icon="pi pi-arrow-left"
          severity="secondary"
          [text]="true"
          [label]="'purchasing.suppliers.back' | transloco"
          routerLink="/purchasing/suppliers"
        />
        @if (canManage()) {
          <p-button
            icon="pi pi-pencil"
            severity="secondary"
            [label]="'common.edit' | transloco"
            [disabled]="busy()"
            data-testid="supplier-edit"
            (onClick)="formVisible.set(true)"
          />
          <p-button
            [icon]="s.status === 'ACTIVE' ? 'pi pi-ban' : 'pi pi-replay'"
            severity="secondary"
            [outlined]="true"
            [label]="
              (s.status === 'ACTIVE'
                ? 'purchasing.suppliers.deactivate'
                : 'purchasing.suppliers.activate'
              ) | transloco
            "
            [disabled]="busy()"
            data-testid="supplier-toggle"
            (onClick)="toggleStatus(s)"
          />
          <p-button
            icon="pi pi-trash"
            severity="danger"
            [outlined]="true"
            [label]="'common.delete' | transloco"
            [disabled]="busy()"
            data-testid="supplier-delete"
            (onClick)="remove(s)"
          />
        }
      </app-page-header>

      <section class="panel" data-testid="supplier-card">
        <dl>
          <div>
            <dt>{{ 'purchasing.suppliers.taxId' | transloco }}</dt>
            <dd>{{ s.tax_id ?? '—' }}</dd>
          </div>
          <div>
            <dt>{{ 'purchasing.suppliers.email' | transloco }}</dt>
            <dd>{{ s.email ?? '—' }}</dd>
          </div>
          <div>
            <dt>{{ 'purchasing.suppliers.phone' | transloco }}</dt>
            <dd>{{ s.phone ?? '—' }}</dd>
          </div>
          <div>
            <dt>{{ 'purchasing.suppliers.paymentTerms' | transloco }}</dt>
            <dd>{{ 'purchasing.suppliers.daysN' | transloco: { n: s.payment_terms_days } }}</dd>
          </div>
          @if (s.notes) {
            <div class="wide">
              <dt>{{ 'purchasing.suppliers.notes' | transloco }}</dt>
              <dd class="notes">{{ s.notes }}</dd>
            </div>
          }
        </dl>
      </section>

      <section class="panel products" data-testid="supplier-products">
        <h2>{{ 'purchasing.suppliers.products.title' | transloco }}</h2>
        <p class="field-hint">{{ 'purchasing.suppliers.products.hint' | transloco }}</p>
        @if (canManage()) {
          <div class="picker">
            <app-variant-picker
              inputId="sup-add-variant"
              [placeholder]="'purchasing.suppliers.products.add' | transloco"
              (picked)="addProduct($event)"
            />
          </div>
        }
        @if (products.error()) {
          <p-message severity="error">{{ 'admin.common.loadError' | transloco }}</p-message>
        }
        <p-table
          [value]="products.items()"
          dataKey="id"
          styleClass="stack-table"
          [loading]="products.loading()"
          data-testid="supplier-products-table"
        >
          <ng-template #header>
            <tr>
              <th>{{ 'purchasing.suppliers.products.sku' | transloco }}</th>
              <th>{{ 'purchasing.suppliers.products.name' | transloco }}</th>
              <th>{{ 'purchasing.suppliers.products.supplierSku' | transloco }}</th>
              <th class="num">{{ 'purchasing.suppliers.products.lastCost' | transloco }}</th>
              <th>{{ 'purchasing.suppliers.products.preferred' | transloco }}</th>
              @if (canManage()) {
                <th></th>
              }
            </tr>
          </ng-template>
          <ng-template #body let-p>
            <tr [attr.data-testid]="'supplier-product-' + p.variant_id">
              <td [attr.data-label]="'purchasing.suppliers.products.sku' | transloco">
                <code>{{ p.sku }}</code>
              </td>
              <td [attr.data-label]="'purchasing.suppliers.products.name' | transloco">
                {{ p.display_name }}
              </td>
              <td [attr.data-label]="'purchasing.suppliers.products.supplierSku' | transloco">
                {{ p.supplier_sku ?? '—' }}
              </td>
              <td
                class="num"
                [attr.data-label]="'purchasing.suppliers.products.lastCost' | transloco"
              >
                @if (p.last_cost !== null) {
                  {{ p.last_cost | money }}
                  <small class="field-hint">{{ p.last_cost_at | dateTz: 'date' }}</small>
                } @else {
                  —
                }
              </td>
              <td [attr.data-label]="'purchasing.suppliers.products.preferred' | transloco">
                @if (canManage()) {
                  <p-button
                    [icon]="p.is_preferred ? 'pi pi-star-fill' : 'pi pi-star'"
                    [text]="true"
                    [rounded]="true"
                    [ariaLabel]="
                      (p.is_preferred
                        ? 'purchasing.suppliers.products.unprefer'
                        : 'purchasing.suppliers.products.prefer'
                      ) | transloco
                    "
                    [pTooltip]="
                      (p.is_preferred
                        ? 'purchasing.suppliers.products.unprefer'
                        : 'purchasing.suppliers.products.prefer'
                      ) | transloco
                    "
                    [disabled]="productBusy()"
                    [attr.data-testid]="'supplier-product-prefer-' + p.variant_id"
                    (onClick)="togglePreferred(p)"
                  />
                } @else if (p.is_preferred) {
                  <i
                    class="pi pi-star-fill"
                    [attr.aria-label]="'purchasing.suppliers.products.preferred' | transloco"
                  ></i>
                }
              </td>
              @if (canManage()) {
                <td class="row-actions">
                  <p-button
                    icon="pi pi-pencil"
                    [text]="true"
                    severity="secondary"
                    [ariaLabel]="'purchasing.suppliers.products.editSku' | transloco"
                    [pTooltip]="'purchasing.suppliers.products.editSku' | transloco"
                    [disabled]="productBusy()"
                    (onClick)="openSku(p)"
                  />
                  <span [pTooltip]="removeBlocked() ? (removeBlocked()! | transloco) : undefined">
                    <p-button
                      icon="pi pi-times"
                      [text]="true"
                      severity="danger"
                      [ariaLabel]="'purchasing.suppliers.products.remove' | transloco"
                      [disabled]="productBusy() || !!removeBlocked()"
                      [attr.data-testid]="'supplier-product-remove-' + p.variant_id"
                      (onClick)="removeProduct(p)"
                    />
                  </span>
                </td>
              }
            </tr>
          </ng-template>
          <ng-template #emptymessage
            ><tr>
              <td colspan="100" class="table-empty">
                @if (!products.loading()) {
                  <app-empty-state
                    icon="pi-box"
                    [title]="'purchasing.suppliers.products.empty' | transloco"
                  />
                }
              </td></tr
          ></ng-template>
        </p-table>
        @if (products.hasMore()) {
          <div class="more">
            <p-button
              [label]="'common.loadMore' | transloco"
              severity="secondary"
              [outlined]="true"
              [loading]="products.loading()"
              (onClick)="products.loadMore()"
            />
          </div>
        }
      </section>

      <app-supplier-dialog
        [(visible)]="formVisible"
        [supplier]="s"
        (saved)="supplier.set($event)"
        (stale)="reload()"
      />
      <p-dialog
        [(visible)]="skuOpen"
        [modal]="true"
        [header]="'purchasing.suppliers.products.editSku' | transloco"
        [style]="{ width: '26rem' }"
        [breakpoints]="breakpoints"
        [closable]="!productBusy()"
        [closeOnEscape]="!productBusy()"
      >
        <form class="form-stack" (ngSubmit)="saveSku()">
          <div class="form-field">
            <label for="sup-sku">{{ skuTarget()?.sku }} · {{ skuTarget()?.display_name }}</label>
            <input
              pInputText
              id="sup-sku"
              name="sku"
              [maxlength]="skuMax"
              [ngModel]="skuText()"
              (ngModelChange)="skuText.set($event)"
              data-testid="supplier-sku-input"
            />
            <small class="field-hint">{{
              'purchasing.suppliers.products.skuHint' | transloco
            }}</small>
          </div>
          <div class="actions">
            <p-button
              type="button"
              severity="secondary"
              [outlined]="true"
              [label]="'common.cancel' | transloco"
              [disabled]="productBusy()"
              (onClick)="skuOpen.set(false)"
            />
            <p-button
              type="submit"
              [label]="'common.save' | transloco"
              [loading]="productBusy()"
              data-testid="supplier-sku-save"
            />
          </div>
        </form>
      </p-dialog>
    }
  `,
  styles: `
    dl {
      margin: 0;
      display: grid;
      gap: 0.6rem 1.5rem;
      grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
    }
    dl > div {
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
    }
    dt {
      color: var(--p-text-muted-color);
      font-size: 0.85rem;
    }
    dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .wide {
      grid-column: 1 / -1;
    }
    .notes {
      white-space: pre-line;
    }
    .products {
      margin-top: 1rem;
    }
    h2 {
      margin: 0 0 0.25rem;
      font-size: 1.05rem;
    }
    .picker {
      max-width: 28rem;
      margin: 0.75rem 0;
    }
    .num {
      text-align: right;
    }
    .num small {
      display: block;
    }
    .row-actions {
      white-space: nowrap;
      text-align: right;
    }
    .more {
      display: flex;
      justify-content: center;
      padding-top: 0.75rem;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class SupplierDetailPage {
  private readonly api = inject(SuppliersApi);
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly toast = inject(MessageService);
  private readonly confirm = inject(ConfirmService);
  private readonly i18n = inject(TranslocoService);

  /** Route param `:id`. */
  readonly id = input.required<string>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly skuMax = SUPPLIER_SKU_MAX;
  protected readonly supplier = signal<Supplier | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly productBusy = signal(false);
  protected readonly formVisible = signal(false);
  protected readonly skuOpen = signal(false);
  protected readonly skuTarget = signal<SupplierProduct | null>(null);
  protected readonly skuText = signal('');
  protected readonly canManage = computed(() =>
    this.auth.hasPermission('purchasing.suppliers.manage'),
  );

  protected readonly products = new CursorList<SupplierProduct>((cursor) =>
    this.api.products(this.id(), cursor),
  );
  /**
   * Removing rewrites the whole list (`replace`, re-read from the server first), which keeps at least one product
   * (the backend takes 1 to 500 items); it waits for a successful load. The reason it is blocked (i18n key) or null.
   */
  protected readonly removeBlocked = computed(() => {
    if (this.products.loading() || this.products.error())
      return 'purchasing.suppliers.products.removeWait';
    if (!this.products.hasMore() && this.products.items().length <= 1)
      return 'purchasing.suppliers.products.removeLast';
    return null;
  });

  constructor() {
    // The page can be reused for another supplier (same route, new id): everything shown is reloaded for it.
    effect(() => {
      this.id();
      untracked(() => {
        this.supplier.set(null);
        this.loadError.set(null);
        this.skuOpen.set(false);
        this.formVisible.set(false);
        void this.reload();
        this.products.reset();
      });
    });
  }

  /**
   * Reads the supplier again. `clearOnError`: the record shown may no longer be what the server holds (a mutation
   * with an unknown outcome), so a failed read clears it with its actions until a retry succeeds.
   */
  protected async reload(clearOnError = false): Promise<void> {
    const id = this.id();
    try {
      const s = await firstValueFrom(this.api.get(id));
      if (id !== this.id()) return;
      this.supplier.set(s);
      this.loadError.set(null);
    } catch (e) {
      if (id !== this.id()) return;
      // Gone (e.g. a delete whose answer was lost): nothing is left to act on.
      if (clearOnError || (isApiError(e) && e.status === 404)) this.supplier.set(null);
      this.loadError.set(apiErrorMessage(this.i18n, e));
    }
  }

  protected async toggleStatus(s: Supplier): Promise<void> {
    const activate = s.status !== 'ACTIVE';
    if (!activate) {
      const ok = await this.confirm.ask({
        message: this.i18n.translate('purchasing.suppliers.deactivateConfirm', { name: s.name }),
        danger: true,
        acceptLabel: this.i18n.translate('purchasing.suppliers.deactivate'),
      });
      if (!ok) return;
    }
    await this.run(async () => {
      const updated = await firstValueFrom(
        this.api.update(s.id, s.version, { status: activate ? 'ACTIVE' : 'INACTIVE' }),
      );
      // A late answer for a supplier no longer shown is dropped.
      if (updated.id !== this.id()) return;
      this.supplier.set(updated);
      this.saved();
    });
  }

  protected async remove(s: Supplier): Promise<void> {
    const ok = await this.confirm.ask({
      message: this.i18n.translate('purchasing.suppliers.deleteConfirm', { name: s.name }),
      danger: true,
      acceptLabel: this.i18n.translate('common.delete'),
    });
    if (!ok) return;
    await this.run(async () => {
      await firstValueFrom(this.api.delete(s.id));
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('purchasing.suppliers.deleted'),
        life: 3000,
      });
      await this.router.navigate(['/purchasing/suppliers']);
    });
  }

  /**
   * Runs a supplier action. A version conflict or an unknown outcome reloads the supplier, and the actions stay
   * disabled until that read settles; if it fails, the record is cleared (with a retry) instead of staying actionable.
   */
  private async run(action: () => Promise<void>): Promise<void> {
    if (this.busy()) return;
    const id = this.id();
    this.busy.set(true);
    try {
      await action();
    } catch (e) {
      if (id !== this.id()) return;
      if (isVersionConflict(e)) {
        this.toast.add({ severity: 'warn', summary: this.i18n.translate('admin.common.stale') });
        await this.reload(true);
      } else {
        this.toast.add({ severity: 'error', summary: apiErrorMessage(this.i18n, e), life: 6000 });
        if (isTransientError(e)) await this.reload(true);
      }
    } finally {
      this.busy.set(false);
    }
  }

  protected addProduct(v: VariantOption): void {
    if (this.products.items().some((p) => p.variant_id === v.id)) {
      this.toast.add({
        severity: 'info',
        summary: this.i18n.translate('purchasing.suppliers.products.already', { sku: v.sku }),
        life: 3000,
      });
      return;
    }
    void this.upsert([{ variant_id: v.id }]);
  }

  protected togglePreferred(p: SupplierProduct): void {
    void this.upsert([{ variant_id: p.variant_id, is_preferred: !p.is_preferred }]);
  }

  protected openSku(p: SupplierProduct): void {
    this.skuTarget.set(p);
    this.skuText.set(p.supplier_sku ?? '');
    this.skuOpen.set(true);
  }

  protected async saveSku(): Promise<void> {
    const p = this.skuTarget();
    if (!p) return;
    const sku = this.skuText().trim();
    if (sku === (p.supplier_sku ?? '')) {
      this.skuOpen.set(false);
      return;
    }
    // "" clears the supplier's SKU (null would keep it). After an unknown outcome the dialog closes: it is reopened
    // on the reloaded row, so a stale baseline never skips a save as "unchanged".
    const r = await this.upsert([{ variant_id: p.variant_id, supplier_sku: sku }]);
    if (r !== 'failed' && this.skuTarget() === p) this.skuOpen.set(false);
  }

  protected async removeProduct(p: SupplierProduct): Promise<void> {
    if (this.removeBlocked()) return;
    const ok = await this.confirm.ask({
      message: this.i18n.translate('purchasing.suppliers.products.removeConfirm', {
        sku: p.sku,
      }),
      danger: true,
      acceptLabel: this.i18n.translate('purchasing.suppliers.products.remove'),
    });
    if (!ok || this.removeBlocked() || this.productBusy()) return;
    const id = this.id();
    // Reading the list and replacing it is one exclusive operation: no other product write starts in between.
    this.productBusy.set(true);
    try {
      // The replacement is built from the server's current list (not the pages shown), so a product another
      // operator added meanwhile is kept; every other relation is listed with nulls (kept as it is).
      let current: SupplierProduct[];
      try {
        current = await loadAllPages((cursor) => this.api.products(id, cursor, 200));
      } catch (e) {
        if (id === this.id())
          this.toast.add({ severity: 'error', summary: apiErrorMessage(this.i18n, e), life: 6000 });
        return;
      }
      if (id !== this.id()) return;
      const rest = current.filter((x) => x.variant_id !== p.variant_id);
      if (!rest.length) {
        this.toast.add({
          severity: 'warn',
          summary: this.i18n.translate('purchasing.suppliers.products.removeLast'),
          life: 6000,
        });
        this.products.reset();
        return;
      }
      const r = await this.send(
        id,
        rest.map((x) => ({ variant_id: x.variant_id })),
        true,
      );
      if (r === 'ok') this.products.reset();
    } finally {
      this.productBusy.set(false);
    }
  }

  /**
   * Sends the items for the supplier shown and merges the relations the server returns into the list. `unknown`:
   * the request may have been applied (network, 5xx), and the list is reloaded from the server.
   */
  private async upsert(items: SupplierProductInput[]): Promise<'ok' | 'failed' | 'unknown'> {
    if (this.productBusy()) return 'failed';
    this.productBusy.set(true);
    try {
      return await this.send(this.id(), items);
    } finally {
      this.productBusy.set(false);
    }
  }

  /** The request itself, for a caller that already holds `productBusy`. */
  private async send(
    id: string,
    items: SupplierProductInput[],
    replace = false,
  ): Promise<'ok' | 'failed' | 'unknown'> {
    try {
      const updated = await firstValueFrom(this.api.upsertProducts(id, items, replace));
      if (id !== this.id()) return 'failed';
      this.merge(updated);
      this.saved();
      return 'ok';
    } catch (e) {
      if (id !== this.id()) return 'failed';
      this.toast.add({ severity: 'error', summary: apiErrorMessage(this.i18n, e), life: 6000 });
      if (isApiError(e) && !isTransientError(e)) return 'failed';
      this.products.reset();
      return 'unknown';
    }
  }

  /**
   * Replaces the returned relations in place and appends the new ones. While pages are unloaded (a new relation may
   * sit in one of them) or a load is in flight (its response predates the change), the list is reloaded instead:
   * a reset discards the pending load.
   */
  private merge(updated: SupplierProduct[]): void {
    const list = this.products.items();
    const added = updated.filter((p) => !list.some((x) => x.variant_id === p.variant_id));
    if (added.length && (this.products.hasMore() || this.products.loading())) {
      this.products.reset();
      return;
    }
    const byVariant = new Map(updated.map((p) => [p.variant_id, p]));
    this.products.items.set([...list.map((p) => byVariant.get(p.variant_id) ?? p), ...added]);
  }

  private saved(): void {
    this.toast.add({
      severity: 'success',
      summary: this.i18n.translate('admin.common.saved'),
      life: 3000,
    });
  }
}
