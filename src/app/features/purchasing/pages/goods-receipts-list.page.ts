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
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { CursorList } from '@shared/state/cursor-list';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { GoodsReceiptsApi } from '../data/goods-receipts.api';
import { GOODS_RECEIPT_STATUSES, GoodsReceipt, GoodsReceiptStatus } from '../data/models';
import { SupplierLookup } from '../data/supplier-lookup';
import { SuppliersApi } from '../data/suppliers.api';

/** COM-03: goods receipts, newest first, filtered by status and supplier; direct receipts start here. */
@Component({
  selector: 'app-goods-receipts-list-page',
  imports: [
    FormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    SelectModule,
    TableModule,
    DateTzPipe,
    EmptyStateComponent,
    MoneyPipe,
    PageHeaderComponent,
    StatusTagComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'purchasing.receipts.title' | transloco"
      [subtitle]="'purchasing.receipts.subtitle' | transloco"
    >
      @if (canDirect()) {
        <p-button
          icon="pi pi-plus"
          [label]="'purchasing.receipts.newDirect' | transloco"
          routerLink="/purchasing/receipts/new"
          data-testid="gr-new-direct"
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
        [ariaLabel]="'purchasing.receipts.status' | transloco"
        data-testid="gr-status-filter"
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
        data-testid="gr-table"
      >
        <ng-template #header>
          <tr>
            <th>{{ 'purchasing.receipts.code' | transloco }}</th>
            <th>{{ 'purchasing.orders.supplier' | transloco }}</th>
            <th>{{ 'purchasing.receipts.origin' | transloco }}</th>
            <th>{{ 'purchasing.receipts.receivedAt' | transloco }}</th>
            <th>{{ 'purchasing.receipts.invoice' | transloco }}</th>
            <th>{{ 'purchasing.receipts.status' | transloco }}</th>
            <th class="num">{{ 'purchasing.receipts.total' | transloco }}</th>
          </tr>
        </ng-template>
        <ng-template #body let-r>
          <tr [attr.data-testid]="'gr-row-' + r.code">
            <td [attr.data-label]="'purchasing.receipts.code' | transloco">
              <a [routerLink]="['/purchasing/receipts', r.id]">{{ r.code }}</a>
            </td>
            <td [attr.data-label]="'purchasing.orders.supplier' | transloco">
              {{ suppliers.name(r.supplier_id) }}
            </td>
            <td [attr.data-label]="'purchasing.receipts.origin' | transloco">
              @if (r.purchase_order_id) {
                <a [routerLink]="['/purchasing/orders', r.purchase_order_id]">{{
                  'purchasing.receipts.fromOrder' | transloco
                }}</a>
              } @else {
                {{ 'purchasing.receipts.direct' | transloco }}
              }
            </td>
            <td [attr.data-label]="'purchasing.receipts.receivedAt' | transloco">
              {{ r.received_at | dateTz }}
            </td>
            <td [attr.data-label]="'purchasing.receipts.invoice' | transloco">
              {{ r.supplier_invoice_number ?? '—' }}
            </td>
            <td [attr.data-label]="'purchasing.receipts.status' | transloco">
              <app-status-tag
                [status]="r.status"
                [label]="'purchasing.receipts.statuses.' + r.status | transloco"
              />
            </td>
            <td class="num" [attr.data-label]="'purchasing.receipts.total' | transloco">
              {{ r.total | money }}
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage
          ><tr>
            <td colspan="100" class="table-empty">
              @if (!list.loading()) {
                <app-empty-state
                  icon="pi-box"
                  [title]="
                    (status() || supplierId()
                      ? 'purchasing.receipts.none'
                      : 'purchasing.receipts.empty'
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
export class GoodsReceiptsListPage {
  private readonly api = inject(GoodsReceiptsApi);
  private readonly auth = inject(AuthStore);
  private readonly i18n = inject(TranslocoService);

  protected readonly suppliers = new SupplierLookup(inject(SuppliersApi));
  protected readonly status = signal<GoodsReceiptStatus | null>(null);
  protected readonly supplierId = signal<string | null>(null);
  protected readonly canDirect = computed(
    () =>
      this.auth.hasPermission('purchasing.receipts.create') &&
      this.auth.hasPermission('purchasing.receipts.direct'),
  );
  private readonly lang = toSignal(this.i18n.langChanges$, {
    initialValue: this.i18n.getActiveLang(),
  });
  protected readonly statusOptions = computed(() => {
    this.lang();
    return [
      { value: null, label: this.i18n.translate('purchasing.orders.allStatuses') },
      ...GOODS_RECEIPT_STATUSES.map((s) => ({
        value: s,
        label: this.i18n.translate(`purchasing.receipts.statuses.${s}`),
      })),
    ];
  });

  protected readonly list = new CursorList<GoodsReceipt>((cursor) =>
    this.api.list({ status: this.status(), supplier_id: this.supplierId(), cursor }),
  );

  constructor() {
    this.list.reset();
    void this.suppliers.load();
  }

  protected onStatus(s: GoodsReceiptStatus | null): void {
    this.status.set(s);
    this.list.reset();
  }

  protected onSupplier(id: string | null): void {
    this.supplierId.set(id ?? null);
    this.list.reset();
  }
}
