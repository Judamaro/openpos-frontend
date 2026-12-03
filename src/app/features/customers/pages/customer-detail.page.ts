// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { firstValueFrom } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { OverrideService } from '@core/override/override.service';
import { Customer, CustomerSale, CustomerStats } from '@shared/customers/customer.models';
import { CustomersApi } from '@shared/customers/customers.api';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { QtyPipe } from '@shared/pipes/qty.pipe';
import { CursorList } from '@shared/state/cursor-list';
import { ListSort } from '@shared/state/list-sort';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { saveBlob } from '@shared/util/download';
import { AnonymizeDialogComponent } from '../components/anonymize-dialog.component';
import { CustomerFormDialogComponent } from '../components/customer-form-dialog.component';

/** CLI-01/02: customer card, purchase history + stats, data export (habeas data), edit and anonymize. */
@Component({
  selector: 'app-customer-detail-page',
  imports: [
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    TableModule,
    AnonymizeDialogComponent,
    CustomerFormDialogComponent,
    DateTzPipe,
    EmptyStateComponent,
    MoneyPipe,
    PageHeaderComponent,
    QtyPipe,
    StatusTagComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (error(); as e) {
      <p-message severity="error" data-testid="customer-error">{{ e }}</p-message>
    }
    @if (customer(); as c) {
      <app-page-header [title]="c.full_name">
        <a routerLink="/customers">
          <p-button
            type="button"
            icon="pi pi-arrow-left"
            severity="secondary"
            [outlined]="true"
            [label]="'customers.detail.back' | transloco"
          />
        </a>
        @if (canEdit()) {
          <p-button
            type="button"
            icon="pi pi-pencil"
            severity="secondary"
            [label]="'common.edit' | transloco"
            data-testid="customer-edit"
            (onClick)="formVisible.set(true)"
          />
        }
        @if (!c.is_system) {
          <p-button
            type="button"
            icon="pi pi-download"
            severity="secondary"
            [outlined]="true"
            [label]="'customers.detail.export' | transloco"
            [loading]="exporting()"
            data-testid="customer-export"
            (onClick)="exportData()"
          />
        }
        @if (canAnonymize()) {
          <p-button
            type="button"
            icon="pi pi-eraser"
            severity="danger"
            [outlined]="true"
            [label]="'customers.detail.anonymize' | transloco"
            data-testid="customer-anonymize"
            (onClick)="anonymizeVisible.set(true)"
          />
        }
      </app-page-header>

      @if (c.status === 'ANONYMIZED') {
        <p-message severity="warn" data-testid="customer-anonymized">{{
          'customers.detail.anonymized' | transloco
        }}</p-message>
      }

      <div class="layout">
        <section class="panel" data-testid="customer-card">
          <h2>{{ 'customers.detail.data' | transloco }}</h2>
          <dl>
            <div>
              <dt>{{ 'customers.form.type' | transloco }}</dt>
              <dd>{{ 'customers.type.' + c.type | transloco }}</dd>
            </div>
            <div>
              <dt>{{ 'customers.cols.document' | transloco }}</dt>
              <dd>
                {{ c.document_type ? c.document_type + ' ' + (c.document_number ?? '') : '—' }}
              </dd>
            </div>
            <div>
              <dt>{{ 'customers.cols.phone' | transloco }}</dt>
              <dd>{{ c.phone_e164 ?? '—' }}</dd>
            </div>
            <div>
              <dt>{{ 'customers.cols.email' | transloco }}</dt>
              <dd>{{ c.email ?? '—' }}</dd>
            </div>
            <div>
              <dt>{{ 'customers.form.address' | transloco }}</dt>
              <dd>{{ c.address ?? '—' }}{{ c.city ? ', ' + c.city : '' }}</dd>
            </div>
            <div>
              <dt>{{ 'customers.form.marketing' | transloco }}</dt>
              <dd>
                {{
                  (c.marketing_opt_in ? 'customers.detail.yes' : 'customers.detail.no') | transloco
                }}
                @if (c.privacy_policy_version) {
                  <small class="field-hint">({{ c.privacy_policy_version }})</small>
                }
              </dd>
            </div>
            @if (c.notes) {
              <div class="wide">
                <dt>{{ 'customers.form.notes' | transloco }}</dt>
                <dd>{{ c.notes }}</dd>
              </div>
            }
          </dl>
        </section>

        <section class="panel" data-testid="customer-stats">
          <h2>{{ 'customers.stats.title' | transloco }}</h2>
          @if (stats(); as s) {
            <dl>
              <div>
                <dt>{{ 'customers.stats.purchases' | transloco }}</dt>
                <dd data-testid="stat-count">{{ s.purchases_count }}</dd>
              </div>
              <div>
                <dt>{{ 'customers.stats.spent' | transloco }}</dt>
                <dd data-testid="stat-spent">{{ s.total_spent | money }}</dd>
              </div>
              <div>
                <dt>{{ 'customers.stats.avg' | transloco }}</dt>
                <dd>{{ s.avg_ticket | money }}</dd>
              </div>
              <div>
                <dt>{{ 'customers.stats.last' | transloco }}</dt>
                <dd>{{ s.last_purchase_at ? (s.last_purchase_at | dateTz) : '—' }}</dd>
              </div>
            </dl>
            @if (s.top_products.length) {
              <h3>{{ 'customers.stats.top' | transloco }}</h3>
              <ol class="top">
                @for (p of s.top_products; track p.variant_id) {
                  <li>
                    {{ p.name }} <small class="field-hint">{{ p.sku }}</small>
                    <strong>{{ p.units | qty }}</strong>
                  </li>
                }
              </ol>
            }
          } @else {
            <p class="field-hint">{{ 'common.loading' | transloco }}</p>
          }
        </section>
      </div>

      <section class="panel history">
        <h2>{{ 'customers.history.title' | transloco }}</h2>
        <p-table
          [value]="history.items()"
          [lazy]="true"
          [lazyLoadOnInit]="false"
          (onLazyLoad)="historySort.apply($event)"
          dataKey="sale_id"
          styleClass="stack-table"
          [loading]="history.loading()"
          data-testid="customer-history"
        >
          <ng-template #header>
            <tr>
              <th pSortableColumn="ticket_number">
                {{ 'salesHistory.cols.ticket' | transloco }} <p-sort-icon field="ticket_number" />
              </th>
              <th pSortableColumn="completed_at">
                {{ 'salesHistory.cols.date' | transloco }} <p-sort-icon field="completed_at" />
              </th>
              <th class="num" pSortableColumn="total">
                {{ 'salesHistory.cols.total' | transloco }} <p-sort-icon field="total" />
              </th>
              <th>{{ 'salesHistory.cols.status' | transloco }}</th>
            </tr>
          </ng-template>
          <ng-template #body let-s>
            <tr [attr.data-testid]="'history-row-' + s.ticket_number">
              <td [attr.data-label]="'salesHistory.cols.ticket' | transloco">
                @if (canOpenSales()) {
                  <a [routerLink]="['/sales', s.sale_id]" data-testid="history-sale-link">{{
                    s.ticket_number
                  }}</a>
                } @else {
                  {{ s.ticket_number }}
                }
                @if (s.lines) {
                  <small class="field-hint lines">{{ linesText(s) }}</small>
                }
              </td>
              <td [attr.data-label]="'salesHistory.cols.date' | transloco">
                {{ s.completed_at | dateTz }}
              </td>
              <td class="num" [attr.data-label]="'salesHistory.cols.total' | transloco">
                {{ s.total | money }}
              </td>
              <td [attr.data-label]="'salesHistory.cols.status' | transloco">
                <app-status-tag
                  [status]="s.status"
                  [label]="'salesHistory.status.' + s.status | transloco"
                />
              </td>
            </tr>
          </ng-template>
          <ng-template #emptymessage
            ><tr>
              <td colspan="100" class="table-empty">
                @if (history.empty()) {
                  <app-empty-state
                    icon="pi-receipt"
                    [title]="'customers.history.empty' | transloco"
                  />
                }
              </td></tr
          ></ng-template>
        </p-table>
        @if (history.hasMore()) {
          <div class="more">
            <p-button
              severity="secondary"
              [outlined]="true"
              [label]="'common.loadMore' | transloco"
              [loading]="history.loading()"
              (onClick)="history.loadMore()"
            />
          </div>
        }
      </section>

      <app-customer-form-dialog
        [(visible)]="formVisible"
        [customer]="c"
        (saved)="onSaved($event)"
        (stale)="reload()"
      />
      <app-anonymize-dialog
        [(visible)]="anonymizeVisible"
        [name]="c.full_name"
        [keyword]="'customers.anonymize.keyword' | transloco"
        [busy]="anonymizing()"
        [error]="anonymizeError()"
        (confirmed)="anonymize()"
      />
    } @else if (!error()) {
      <p>{{ 'common.loading' | transloco }}</p>
    }
  `,
  styles: `
    .layout {
      display: grid;
      gap: 1rem;
      grid-template-columns: 1fr;
      margin-bottom: 1rem;
      @media (min-width: 992px) {
        grid-template-columns: 1fr 1fr;
        align-items: start;
      }
    }
    h2 {
      margin: 0 0 0.75rem;
      font-size: 1.05rem;
    }
    h3 {
      margin: 1rem 0 0.4rem;
      font-size: 0.95rem;
    }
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
    .top {
      margin: 0;
      padding-left: 1.2rem;
    }
    .top li strong {
      margin-left: 0.5rem;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .lines {
      display: block;
    }
    .more {
      display: flex;
      justify-content: center;
      padding-top: 1rem;
    }
  `,
})
export class CustomerDetailPage implements OnInit {
  private readonly api = inject(CustomersApi);
  private readonly auth = inject(AuthStore);
  private readonly i18n = inject(TranslocoService);
  private readonly toast = inject(MessageService);
  private readonly override = inject(OverrideService);

  /** Route param `:id`. */
  readonly id = input.required<string>();

  protected readonly customer = signal<Customer | null>(null);
  protected readonly stats = signal<CustomerStats | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly formVisible = signal(false);
  protected readonly anonymizeVisible = signal(false);
  protected readonly anonymizing = signal(false);
  protected readonly anonymizeError = signal<string | null>(null);
  protected readonly exporting = signal(false);

  protected readonly history = new CursorList<CustomerSale>((cursor) =>
    this.api.sales(this.id(), { cursor, limit: 20, sort: this.historySort.param() }),
  );
  protected readonly historySort = new ListSort(['ticket_number', 'completed_at', 'total'], () =>
    this.history.reset(),
  );

  private readonly editable = computed(() => {
    const c = this.customer();
    return !!c && !c.is_system && c.status !== 'ANONYMIZED';
  });
  protected readonly canEdit = computed(
    () => this.editable() && this.auth.hasPermission('customers.update'),
  );
  protected readonly canAnonymize = computed(
    () => this.editable() && this.auth.hasPermission('customers.delete'),
  );
  protected readonly canOpenSales = computed(() => this.auth.hasPermission('sales.create'));

  ngOnInit(): void {
    void this.reload();
    this.history.reset();
  }

  protected async reload(): Promise<void> {
    this.error.set(null);
    try {
      this.customer.set(await firstValueFrom(this.api.get(this.id())));
      this.stats.set(await firstValueFrom(this.api.stats(this.id())));
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    }
  }

  protected onSaved(c: Customer): void {
    this.customer.set(c);
    this.toast.add({
      severity: 'success',
      summary: this.i18n.translate('customers.form.saved'),
      life: 3000,
    });
  }

  protected linesText(s: CustomerSale): string {
    return (s.lines ?? []).map((l) => `${l.quantity.replace(/\.?0+$/, '')}× ${l.name}`).join(', ');
  }

  protected async exportData(): Promise<void> {
    this.exporting.set(true);
    try {
      const data = await firstValueFrom(this.api.exportData(this.id()));
      saveBlob(
        new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
        `customer-${this.id()}.json`,
      );
    } catch (e) {
      this.toast.add({
        severity: 'error',
        summary: this.i18n.translate('customers.detail.exportFailed'),
        detail: apiErrorMessage(this.i18n, e),
        life: 6000,
      });
    } finally {
      this.exporting.set(false);
    }
  }

  protected async anonymize(): Promise<void> {
    this.anonymizing.set(true);
    this.anonymizeError.set(null);
    try {
      const c = await firstValueFrom(
        this.override.run((overrideToken) => this.api.anonymize(this.id(), { overrideToken }), {
          permission: 'customers.delete',
          context: { customer_id: this.id() },
        }),
      );
      this.customer.set(c);
      this.anonymizeVisible.set(false);
      this.history.reset();
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('customers.anonymize.done'),
        life: 4000,
      });
    } catch (e) {
      this.anonymizeError.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.anonymizing.set(false);
    }
  }
}
