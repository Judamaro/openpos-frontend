// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { AuthStore } from '@core/auth/auth.store';
import { CalendarDayPipe } from '@shared/pipes/calendar-day.pipe';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { CursorList } from '@shared/state/cursor-list';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { PURCHASE_ORDER_STATUSES, PurchaseOrder, PurchaseOrderStatus } from '../data/models';
import { PurchaseOrdersApi } from '../data/purchase-orders.api';
import { SupplierLookup } from '../data/supplier-lookup';
import { SuppliersApi } from '../data/suppliers.api';

/** COM-02: purchase orders, newest first, filtered by status and supplier. */
@Component({
  selector: 'app-purchase-orders-list-page',
  imports: [
    FormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    SelectModule,
    TableModule,
    CalendarDayPipe,
    DateTzPipe,
    EmptyStateComponent,
    MoneyPipe,
    PageHeaderComponent,
    StatusTagComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'purchasing.orders.title' | transloco"
      [subtitle]="'purchasing.orders.subtitle' | transloco"
    >
      @if (canManage()) {
        <p-button
          icon="pi pi-plus"
          [label]="'purchasing.orders.new' | transloco"
          routerLink="/purchasing/orders/new"
          data-testid="po-new"
        />
      }
    </app-page-header>

    <div class="toolbar">
      <p-select
        [options]="statusOptions()"
        optionLabel="label"
        optionValue="value"
        [ngModel]="status()"
        (ngModelChange)="onStatus($event)"
        [ariaLabel]="'purchasing.orders.status' | transloco"
        data-testid="po-status-filter"
      />
      <p-select
        [options]="suppliers.all()"
        optionLabel="name"
        optionValue="id"
        [filter]="true"
        filterBy="name"
        [showClear]="true"
        [ngModel]="supplierId()"
        (ngModelChange)="onSupplier($event)"
        [placeholder]="'purchasing.orders.allSuppliers' | transloco"
        [ariaLabel]="'purchasing.orders.supplier' | transloco"
        data-testid="po-supplier-filter"
      />
    </div>

    @if (list.error()) {
      <p-message severity="error">{{ 'admin.common.loadError' | transloco }}</p-message>
    }
    <div class="panel">
      <p-table
        [value]="list.items()"
        dataKey="id"
        styleClass="stack-table"
        [loading]="list.loading()"
        data-testid="po-table"
      >
        <ng-template #header>
          <tr>
            <th>{{ 'purchasing.orders.code' | transloco }}</th>
            <th>{{ 'purchasing.orders.supplier' | transloco }}</th>
            <th>{{ 'purchasing.orders.createdAt' | transloco }}</th>
            <th>{{ 'purchasing.orders.expectedAt' | transloco }}</th>
            <th>{{ 'purchasing.orders.status' | transloco }}</th>
            <th class="num">{{ 'purchasing.orders.subtotal' | transloco }}</th>
          </tr>
        </ng-template>
        <ng-template #body let-o>
          <tr [attr.data-testid]="'po-row-' + o.code">
            <td [attr.data-label]="'purchasing.orders.code' | transloco">
              <a [routerLink]="['/purchasing/orders', o.id]">{{ o.code }}</a>
            </td>
            <td [attr.data-label]="'purchasing.orders.supplier' | transloco">
              {{ suppliers.name(o.supplier_id) }}
            </td>
            <td [attr.data-label]="'purchasing.orders.createdAt' | transloco">
              {{ o.created_at | dateTz: 'date' }}
            </td>
            <td [attr.data-label]="'purchasing.orders.expectedAt' | transloco">
              {{ (o.expected_at | calendarDay) || '—' }}
            </td>
            <td [attr.data-label]="'purchasing.orders.status' | transloco">
              <app-status-tag
                [status]="o.status"
                [label]="'purchasing.orders.statuses.' + o.status | transloco"
              />
            </td>
            <td class="num" [attr.data-label]="'purchasing.orders.subtotal' | transloco">
              {{ o.subtotal | money }}
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage
          ><tr>
            <td colspan="100" class="table-empty">
              @if (!list.loading()) {
                <app-empty-state
                  icon="pi-file"
                  [title]="
                    (status() || supplierId()
                      ? 'purchasing.orders.none'
                      : 'purchasing.orders.empty'
                    ) | transloco
                  "
                />
              }
            </td></tr
        ></ng-template>
      </p-table>
      @if (list.hasMore()) {
        <div class="more">
          <p-button
            [label]="'common.loadMore' | transloco"
            severity="secondary"
            [outlined]="true"
            [loading]="list.loading()"
            (onClick)="list.loadMore()"
          />
        </div>
      }
    </div>
  `,
  styles: `
    .toolbar {
      display: flex;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .num {
      text-align: right;
    }
    .more {
      display: flex;
      justify-content: center;
      padding-top: 0.75rem;
    }
  `,
})
export class PurchaseOrdersListPage {
  private readonly api = inject(PurchaseOrdersApi);
  private readonly auth = inject(AuthStore);
  private readonly i18n = inject(TranslocoService);

  protected readonly suppliers = new SupplierLookup(inject(SuppliersApi));
  protected readonly status = signal<PurchaseOrderStatus | null>(null);
  protected readonly supplierId = signal<string | null>(null);
  protected readonly canManage = computed(() =>
    this.auth.hasPermission('purchasing.orders.manage'),
  );
  private readonly lang = toSignal(this.i18n.langChanges$, {
    initialValue: this.i18n.getActiveLang(),
  });
  protected readonly statusOptions = computed(() => {
    this.lang();
    return [
      { value: null, label: this.i18n.translate('purchasing.orders.allStatuses') },
      ...PURCHASE_ORDER_STATUSES.map((s) => ({
        value: s,
        label: this.i18n.translate(`purchasing.orders.statuses.${s}`),
      })),
    ];
  });

  protected readonly list = new CursorList<PurchaseOrder>((cursor) =>
    this.api.list({ status: this.status(), supplier_id: this.supplierId(), cursor }),
  );

  constructor() {
    this.list.reset();
    void this.suppliers.load();
  }

  protected onStatus(s: PurchaseOrderStatus | null): void {
    this.status.set(s);
    this.list.reset();
  }

  protected onSupplier(id: string | null): void {
    this.supplierId.set(id ?? null);
    this.list.reset();
  }
}
