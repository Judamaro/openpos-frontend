// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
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
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { AuthStore } from '@core/auth/auth.store';
import { BusinessSettingsStore } from '@core/settings/business-settings.store';
import { CustomerSearchResult } from '@shared/customers/customer.models';
import { CustomerPickerComponent } from '@shared/customers/customer-picker.component';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import {
  SEARCHABLE_SALE_STATUSES,
  SaleSearchFilters,
  SaleSummary,
} from '@shared/sales/sale.models';
import { buildSaleSearchParams } from '@shared/sales/sales-search';
import { SalesApi } from '@shared/sales/sales.api';
import { CursorList } from '@shared/state/cursor-list';
import { ListSort } from '@shared/state/list-sort';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { DECIMAL_RE } from '@shared/util/decimal';

const dateRange = (g: AbstractControl): ValidationErrors | null => {
  const from = g.get('from')?.value as string;
  const to = g.get('to')?.value as string;
  return from && to && to < from ? { range: true } : null;
};

/** TIC-03 / POS-06: search of sales (ticket, dates, total, customer, last 4 of a payment reference, status). */
@Component({
  selector: 'app-sales-list-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    TableModule,
    CustomerPickerComponent,
    DateTzPipe,
    EmptyStateComponent,
    FieldErrorComponent,
    MoneyPipe,
    PageHeaderComponent,
    StatusTagComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'salesHistory.title' | transloco"
      [subtitle]="(ownOnly() ? 'salesHistory.subtitleOwn' : 'salesHistory.subtitle') | transloco"
    />

    <form
      class="panel filters"
      [formGroup]="form"
      (ngSubmit)="search()"
      novalidate
      data-testid="sales-filters"
    >
      <div class="form-field">
        <label for="sf-ticket">{{ 'salesHistory.filters.ticket' | transloco }}</label>
        <input
          pInputText
          id="sf-ticket"
          formControlName="ticket_number"
          autocomplete="off"
          data-testid="filter-ticket"
        />
      </div>
      <div class="form-field">
        <label for="sf-from">{{ 'salesHistory.filters.from' | transloco }}</label>
        <input
          pInputText
          id="sf-from"
          type="date"
          formControlName="from"
          data-testid="filter-from"
        />
      </div>
      <div class="form-field">
        <label for="sf-to">{{ 'salesHistory.filters.to' | transloco }}</label>
        <input pInputText id="sf-to" type="date" formControlName="to" data-testid="filter-to" />
        @if (form.errors?.['range']) {
          <small class="err" role="alert">{{
            'salesHistory.filters.rangeError' | transloco
          }}</small>
        }
      </div>
      <div class="form-field">
        <label for="sf-total">{{ 'salesHistory.filters.total' | transloco }}</label>
        <input
          pInputText
          id="sf-total"
          formControlName="total"
          inputmode="decimal"
          autocomplete="off"
          data-testid="filter-total"
        />
        <app-field-error [control]="form.controls.total" />
      </div>
      <div class="form-field">
        <label for="sf-last4">{{ 'salesHistory.filters.last4' | transloco }}</label>
        <input
          pInputText
          id="sf-last4"
          formControlName="last4"
          maxlength="4"
          autocomplete="off"
          data-testid="filter-last4"
        />
        <app-field-error [control]="form.controls.last4" />
      </div>
      <div class="form-field">
        <label for="sf-status">{{ 'salesHistory.filters.status' | transloco }}</label>
        <p-select
          inputId="sf-status"
          formControlName="status"
          [options]="statusOptions()"
          optionLabel="label"
          optionValue="value"
          appendTo="body"
          data-testid="filter-status"
        />
      </div>
      @if (canFilterCustomer()) {
        <div class="form-field wide">
          <label for="sf-customer">{{ 'salesHistory.filters.customer' | transloco }}</label>
          <app-customer-picker inputId="sf-customer" [(value)]="customer" />
        </div>
      }
      <div class="actions">
        <p-button
          type="submit"
          icon="pi pi-search"
          [label]="'salesHistory.filters.search' | transloco"
          [disabled]="form.invalid"
          data-testid="sales-search"
        />
        <p-button
          type="button"
          severity="secondary"
          [outlined]="true"
          [label]="'salesHistory.filters.clear' | transloco"
          data-testid="sales-clear"
          (onClick)="clear()"
        />
      </div>
    </form>

    @if (list.error()) {
      <p-message severity="error">{{ 'admin.common.loadError' | transloco }}</p-message>
    }
    <div class="panel">
      <p-table
        [value]="list.items()"
        [lazy]="true"
        [lazyLoadOnInit]="false"
        (onLazyLoad)="sort.apply($event)"
        dataKey="id"
        styleClass="stack-table"
        [loading]="list.loading()"
        data-testid="sales-table"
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
            <th class="num">{{ 'salesHistory.cols.reprints' | transloco }}</th>
          </tr>
        </ng-template>
        <ng-template #body let-s>
          <tr [attr.data-testid]="'sale-row-' + s.ticket_number">
            <td [attr.data-label]="'salesHistory.cols.ticket' | transloco">
              <a [routerLink]="['/sales', s.id]" data-testid="sale-link">{{
                s.ticket_number ?? ('salesHistory.layaway' | transloco)
              }}</a>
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
            <td class="num" [attr.data-label]="'salesHistory.cols.reprints' | transloco">
              {{ s.reprint_count }}
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage
          ><tr>
            <td colspan="100" class="table-empty">
              @if (list.empty() && searched()) {
                <app-empty-state icon="pi-receipt" [title]="'salesHistory.empty' | transloco" />
              }
            </td></tr
        ></ng-template>
      </p-table>
      @if (list.hasMore()) {
        <div class="more">
          <p-button
            severity="secondary"
            [outlined]="true"
            [label]="'common.loadMore' | transloco"
            [loading]="list.loading()"
            data-testid="sales-load-more"
            (onClick)="list.loadMore()"
          />
        </div>
      }
    </div>
  `,
  styles: `
    .filters {
      display: grid;
      grid-template-columns: 1fr;
      gap: 0.75rem 1rem;
      margin-bottom: 1rem;
      @media (min-width: 768px) {
        grid-template-columns: repeat(3, 1fr);
      }
      @media (min-width: 1200px) {
        grid-template-columns: repeat(4, 1fr);
      }
    }
    .wide {
      @media (min-width: 768px) {
        grid-column: span 2;
      }
    }
    .actions {
      display: flex;
      gap: 0.5rem;
      align-items: flex-end;
      flex-wrap: wrap;
    }
    .err {
      color: var(--app-danger-text);
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .more {
      display: flex;
      justify-content: center;
      padding-top: 1rem;
    }
  `,
})
export class SalesListPage implements OnInit {
  private readonly api = inject(SalesApi);
  private readonly auth = inject(AuthStore);
  private readonly settings = inject(BusinessSettingsStore);
  private readonly i18n = inject(TranslocoService);

  protected readonly form = new FormGroup(
    {
      ticket_number: new FormControl('', { nonNullable: true }),
      from: new FormControl('', { nonNullable: true }),
      to: new FormControl('', { nonNullable: true }),
      total: new FormControl('', {
        nonNullable: true,
        validators: [Validators.pattern(DECIMAL_RE)],
      }),
      last4: new FormControl('', { nonNullable: true, validators: [Validators.minLength(4)] }),
      status: new FormControl<string>('', { nonNullable: true }),
    },
    { validators: dateRange },
  );
  protected readonly customer = signal<CustomerSearchResult | null>(null);
  protected readonly searched = signal(false);
  private readonly applied = signal<SaleSearchFilters>({});

  /** The backend lets a caller without `sales.receipt.reprint`/`reports.sales.read` see only his own sales. */
  protected readonly ownOnly = computed(
    () =>
      !this.auth.hasPermission('sales.receipt.reprint') &&
      !this.auth.hasPermission('reports.sales.read'),
  );
  protected readonly canFilterCustomer = computed(() => this.auth.hasPermission('customers.read'));

  protected readonly statusOptions = computed(() => [
    { value: '', label: this.i18n.translate('salesHistory.filters.allStatuses') },
    ...SEARCHABLE_SALE_STATUSES.map((value) => ({
      value,
      label: this.i18n.translate(`salesHistory.status.${value}`),
    })),
  ]);

  protected readonly list = new CursorList<SaleSummary>((cursor) =>
    this.api.search({
      ...buildSaleSearchParams(this.applied(), this.settings.timezone(), cursor),
      sort: this.sort.param(),
    }),
  );
  protected readonly sort = new ListSort(['ticket_number', 'completed_at', 'total'], () =>
    this.list.reset(),
  );

  ngOnInit(): void {
    this.search();
  }

  protected search(): void {
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    this.applied.set({
      ticketNumber: v.ticket_number,
      fromDate: v.from || null,
      toDate: v.to || null,
      total: v.total,
      referenceLast4: v.last4,
      status: (v.status || null) as SaleSearchFilters['status'],
      customerId: this.customer()?.id ?? null,
    });
    this.searched.set(true);
    this.list.reset();
  }

  protected clear(): void {
    this.form.reset();
    this.customer.set(null);
    this.search();
  }
}
