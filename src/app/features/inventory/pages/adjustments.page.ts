// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { firstValueFrom } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { BranchScope } from '@shared/state/branch-scope';
import { CursorList } from '@shared/state/cursor-list';
import { ListSort } from '@shared/state/list-sort';
import { BranchSelectComponent } from '@shared/ui/branch-select/branch-select.component';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { InventoryApi } from '../data/inventory.api';
import { AdjustmentStatus, StockAdjustment } from '../data/models';

/** INV-01: adjustments of a branch. */
@Component({
  selector: 'app-adjustments-page',
  imports: [
    FormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    SelectModule,
    TableModule,
    DateTzPipe,
    MoneyPipe,
    BranchSelectComponent,
    EmptyStateComponent,
    PageHeaderComponent,
    StatusTagComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'inventory.adjustments.title' | transloco"
      [subtitle]="'inventory.adjustments.subtitle' | transloco"
    >
      @if (canAdjust()) {
        <p-button
          icon="pi pi-plus"
          routerLink="/inventory/adjustments/new"
          [label]="'inventory.adjustments.new' | transloco"
          data-testid="adjustment-create"
        />
      }
    </app-page-header>

    <div class="toolbar">
      <app-branch-select />
      <p-select
        [options]="statusOptions()"
        optionLabel="label"
        optionValue="value"
        [ngModel]="status()"
        (ngModelChange)="onStatus($event)"
        [ariaLabel]="'admin.common.statusLabel' | transloco"
        appendTo="body"
      />
    </div>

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
        data-testid="adjustments-table"
      >
        <ng-template #header>
          <tr>
            <th pSortableColumn="number">
              {{ 'inventory.adjustments.code' | transloco }} <p-sort-icon field="number" />
            </th>
            <th pSortableColumn="created_at">
              {{ 'inventory.adjustments.date' | transloco }} <p-sort-icon field="created_at" />
            </th>
            <th>{{ 'inventory.adjustments.reason' | transloco }}</th>
            <th>{{ 'admin.common.statusLabel' | transloco }}</th>
            <th class="num">{{ 'inventory.adjustments.totalValue' | transloco }}</th>
          </tr>
        </ng-template>
        <ng-template #body let-a>
          <tr [attr.data-testid]="'adjustment-row-' + a.code">
            <td [attr.data-label]="'inventory.adjustments.code' | transloco">
              <a [routerLink]="['/inventory/adjustments', a.id]">{{ a.code }}</a>
              @if (a.reverses_id) {
                <small class="field-hint"> ↩</small>
              }
            </td>
            <td [attr.data-label]="'inventory.adjustments.date' | transloco">
              {{ a.created_at | dateTz }}
            </td>
            <td [attr.data-label]="'inventory.adjustments.reason' | transloco">
              {{ reasonName(a.reason_code) }}
            </td>
            <td [attr.data-label]="'admin.common.statusLabel' | transloco">
              <app-status-tag
                [status]="a.status"
                [label]="'inventory.adjustments.status.' + a.status | transloco"
              />
            </td>
            <td class="num" [attr.data-label]="'inventory.adjustments.totalValue' | transloco">
              {{ a.total_value === null ? '—' : (a.total_value | money) }}
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage
          ><tr>
            <td colspan="100" class="table-empty">
              @if (list.empty()) {
                <app-empty-state
                  icon="pi-sliders-h"
                  [title]="'inventory.adjustments.empty' | transloco"
                />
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
            (onClick)="list.loadMore()"
          />
        </div>
      }
    </div>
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
export class AdjustmentsPage implements OnInit {
  private readonly api = inject(InventoryApi);
  private readonly auth = inject(AuthStore);
  private readonly i18n = inject(TranslocoService);
  private readonly scope = inject(BranchScope);

  protected readonly status = signal<AdjustmentStatus | ''>('');
  protected readonly canAdjust = computed(() => this.auth.hasPermission('inventory.adjust'));
  private readonly reasons = signal<Record<string, string>>({});

  protected readonly statusOptions = computed(() =>
    (['', 'DRAFT', 'POSTED', 'REVERSED'] as const).map((value) => ({
      value,
      label: this.i18n.translate(
        value ? `inventory.adjustments.status.${value}` : 'inventory.adjustments.allStatuses',
      ),
    })),
  );

  protected readonly list = new CursorList<StockAdjustment>((cursor) =>
    this.api.adjustments(this.scope.branchId(), this.status(), cursor, this.sort.param()),
  );
  protected readonly sort = new ListSort(['number', 'created_at'], () => this.list.reset());

  constructor() {
    effect(() => {
      this.scope.branchId();
      untracked(() => this.list.reset());
    });
  }

  ngOnInit(): void {
    firstValueFrom(this.api.reasons())
      .then((rs) => this.reasons.set(Object.fromEntries(rs.map((r) => [r.code, r.name]))))
      .catch(() => undefined);
  }

  protected onStatus(v: AdjustmentStatus | ''): void {
    this.status.set(v);
    this.list.reset();
  }

  protected reasonName(code: string): string {
    return this.reasons()[code] ?? code;
  }
}
