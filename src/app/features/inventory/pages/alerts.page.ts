// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TableModule } from 'primeng/table';
import { firstValueFrom } from 'rxjs';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { QtyPipe } from '@shared/pipes/qty.pipe';
import { BranchScope } from '@shared/state/branch-scope';
import { CursorList } from '@shared/state/cursor-list';
import { ListSort } from '@shared/state/list-sort';
import { BranchSelectComponent } from '@shared/ui/branch-select/branch-select.component';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { downloadCsv } from '@shared/util/csv';
import { reorderCsvRows } from '../data/reorder';
import { InventoryApi } from '../data/inventory.api';
import { AlertStatus, ReorderSuggestion, StockAlert } from '../data/models';

type View = 'alerts' | 'reorder';

/** INV-03: low-stock alerts and reorder suggestions. */
@Component({
  selector: 'app-alerts-page',
  imports: [
    FormsModule,
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    SelectModule,
    SelectButtonModule,
    TableModule,
    DateTzPipe,
    QtyPipe,
    BranchSelectComponent,
    EmptyStateComponent,
    PageHeaderComponent,
    StatusTagComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'inventory.alerts.title' | transloco"
      [subtitle]="'inventory.alerts.subtitle' | transloco"
    >
      @if (view() === 'reorder') {
        <p-button
          icon="pi pi-download"
          severity="secondary"
          [outlined]="true"
          [label]="'inventory.alerts.exportCsv' | transloco"
          [disabled]="!suggestions().length"
          data-testid="reorder-export"
          (onClick)="exportCsv()"
        />
      }
    </app-page-header>

    <div class="toolbar">
      <app-branch-select />
      <p-selectbutton
        [options]="viewOptions()"
        optionLabel="label"
        optionValue="value"
        [ngModel]="view()"
        (ngModelChange)="setView($event)"
        [allowEmpty]="false"
        data-testid="alerts-view"
      />
      @if (view() === 'alerts') {
        <p-select
          [options]="statusOptions()"
          optionLabel="label"
          optionValue="value"
          [ngModel]="status()"
          (ngModelChange)="onStatus($event)"
          [ariaLabel]="'admin.common.statusLabel' | transloco"
          appendTo="body"
        />
      }
    </div>

    @if (view() === 'alerts') {
      @if (alerts.error()) {
        <p-message severity="error">{{ 'admin.common.loadError' | transloco }}</p-message>
      }
      <div class="panel">
        <p-table
          [value]="alerts.items()"
          [lazy]="true"
          [lazyLoadOnInit]="false"
          (onLazyLoad)="sort.apply($event)"
          dataKey="id"
          styleClass="stack-table"
          [loading]="alerts.loading()"
          data-testid="alerts-table"
        >
          <ng-template #header>
            <tr>
              <th>{{ 'inventory.stock.sku' | transloco }}</th>
              <th>{{ 'inventory.stock.name' | transloco }}</th>
              <th class="num">{{ 'inventory.alerts.onHandAtTrigger' | transloco }}</th>
              <th class="num">{{ 'inventory.stock.threshold' | transloco }}</th>
              <th pSortableColumn="triggered_at">
                {{ 'inventory.alerts.triggeredAt' | transloco }}
                <p-sort-icon field="triggered_at" />
              </th>
              <th>{{ 'admin.common.statusLabel' | transloco }}</th>
              <th></th>
            </tr>
          </ng-template>
          <ng-template #body let-a>
            <tr [attr.data-testid]="'alert-row-' + a.sku">
              <td [attr.data-label]="'inventory.stock.sku' | transloco">
                <code>{{ a.sku }}</code>
              </td>
              <td [attr.data-label]="'inventory.stock.name' | transloco">{{ a.display_name }}</td>
              <td class="num" [attr.data-label]="'inventory.alerts.onHandAtTrigger' | transloco">
                {{ a.on_hand_at_trigger | qty }}
              </td>
              <td class="num" [attr.data-label]="'inventory.stock.threshold' | transloco">
                {{ a.threshold | qty }}
              </td>
              <td [attr.data-label]="'inventory.alerts.triggeredAt' | transloco">
                {{ a.triggered_at | dateTz }}
              </td>
              <td [attr.data-label]="'admin.common.statusLabel' | transloco">
                <app-status-tag
                  [status]="a.status"
                  [label]="'inventory.alerts.status.' + a.status | transloco"
                />
              </td>
              <td>
                @if (a.status === 'ACTIVE') {
                  <div class="row-actions">
                    <p-button
                      icon="pi pi-bell-slash"
                      [text]="true"
                      severity="secondary"
                      [label]="'inventory.alerts.dismiss' | transloco"
                      [attr.data-testid]="'alert-dismiss-' + a.sku"
                      (onClick)="dismiss(a)"
                    />
                  </div>
                }
              </td>
            </tr>
          </ng-template>
          <ng-template #emptymessage
            ><tr>
              <td colspan="100" class="table-empty">
                @if (alerts.empty()) {
                  <app-empty-state icon="pi-bell" [title]="'inventory.alerts.empty' | transloco" />
                }
              </td></tr
          ></ng-template>
        </p-table>
        @if (alerts.hasMore()) {
          <div class="more">
            <p-button
              severity="secondary"
              [outlined]="true"
              [label]="'common.loadMore' | transloco"
              [loading]="alerts.loading()"
              (onClick)="alerts.loadMore()"
            />
          </div>
        }
      </div>
    } @else {
      @if (reorderError()) {
        <p-message severity="error">{{ 'admin.common.loadError' | transloco }}</p-message>
      }
      <div class="panel">
        <p-table
          [value]="suggestions()"
          dataKey="variant_id"
          styleClass="stack-table"
          [loading]="reorderLoading()"
          data-testid="reorder-table"
        >
          <ng-template #header>
            <tr>
              <th>{{ 'inventory.stock.sku' | transloco }}</th>
              <th>{{ 'inventory.stock.name' | transloco }}</th>
              <th class="num">{{ 'inventory.stock.onHand' | transloco }}</th>
              <th class="num">{{ 'inventory.stock.threshold' | transloco }}</th>
              <th class="num">{{ 'inventory.alerts.avgDailySales' | transloco }}</th>
              <th class="num">{{ 'inventory.alerts.daysOfCover' | transloco }}</th>
              <th class="num">{{ 'inventory.alerts.suggested' | transloco }}</th>
            </tr>
          </ng-template>
          <ng-template #body let-s>
            <tr [attr.data-testid]="'reorder-row-' + s.sku">
              <td [attr.data-label]="'inventory.stock.sku' | transloco">
                <code>{{ s.sku }}</code>
              </td>
              <td [attr.data-label]="'inventory.stock.name' | transloco">{{ s.display_name }}</td>
              <td class="num" [attr.data-label]="'inventory.stock.onHand' | transloco">
                {{ s.on_hand | qty }}
              </td>
              <td class="num" [attr.data-label]="'inventory.stock.threshold' | transloco">
                {{ s.threshold | qty }}
              </td>
              <td class="num" [attr.data-label]="'inventory.alerts.avgDailySales' | transloco">
                {{ s.avg_daily_sales | qty }}
              </td>
              <td class="num" [attr.data-label]="'inventory.alerts.daysOfCover' | transloco">
                {{ s.days_of_cover === null ? '—' : (s.days_of_cover | qty: 1) }}
              </td>
              <td class="num" [attr.data-label]="'inventory.alerts.suggested' | transloco">
                <strong>{{ s.suggested_quantity | qty }}</strong>
              </td>
            </tr>
          </ng-template>
          <ng-template #emptymessage
            ><tr>
              <td colspan="100" class="table-empty">
                @if (!reorderLoading() && !reorderError()) {
                  <app-empty-state
                    icon="pi-shopping-bag"
                    [title]="'inventory.alerts.reorderEmpty' | transloco"
                  />
                }
              </td></tr
          ></ng-template>
        </p-table>
      </div>
    }
  `,
  styles: `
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
export class AlertsPage {
  private readonly api = inject(InventoryApi);
  private readonly i18n = inject(TranslocoService);
  private readonly toast = inject(MessageService);
  private readonly scope = inject(BranchScope);

  protected readonly view = signal<View>('alerts');
  protected readonly status = signal<AlertStatus>('ACTIVE');
  protected readonly suggestions = signal<ReorderSuggestion[]>([]);
  protected readonly reorderLoading = signal(false);
  protected readonly reorderError = signal(false);

  private readonly lang = signal(0);
  protected readonly viewOptions = computed(() => {
    this.lang();
    return (['alerts', 'reorder'] as const).map((value) => ({
      value,
      label: this.i18n.translate(`inventory.alerts.view.${value}`),
    }));
  });
  protected readonly statusOptions = computed(() =>
    (['ACTIVE', 'CLEARED', 'DISMISSED'] as const).map((value) => ({
      value,
      label: this.i18n.translate(`inventory.alerts.status.${value}`),
    })),
  );

  protected readonly alerts = new CursorList<StockAlert>((cursor) =>
    this.api.alerts(this.scope.branchId(), this.status(), cursor, this.sort.param()),
  );
  protected readonly sort = new ListSort(['triggered_at'], () => this.alerts.reset());

  constructor() {
    effect(() => {
      this.scope.branchId();
      untracked(() => this.refresh());
    });
  }

  private refresh(): void {
    if (this.view() === 'alerts') this.alerts.reset();
    else void this.loadSuggestions();
  }

  protected setView(v: View): void {
    this.view.set(v);
    this.refresh();
  }
  protected onStatus(s: AlertStatus): void {
    this.status.set(s);
    this.alerts.reset();
  }

  private async loadSuggestions(): Promise<void> {
    this.reorderLoading.set(true);
    this.reorderError.set(false);
    try {
      this.suggestions.set(
        await firstValueFrom(this.api.reorderSuggestions(this.scope.branchId())),
      );
    } catch {
      this.reorderError.set(true);
    } finally {
      this.reorderLoading.set(false);
    }
  }

  protected async dismiss(a: StockAlert): Promise<void> {
    try {
      await firstValueFrom(this.api.dismissAlert(a.id));
      // The list shows one status at a time, so a dismissed alert leaves the ACTIVE view.
      this.alerts.remove((x) => x.id === a.id);
    } catch (e) {
      this.toast.add({ severity: 'error', summary: apiErrorMessage(this.i18n, e), life: 6000 });
    }
  }

  protected exportCsv(): void {
    downloadCsv('reorder-suggestions.csv', reorderCsvRows(this.suggestions()));
  }
}
