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
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { AuthStore } from '@core/auth/auth.store';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { BranchScope } from '@shared/state/branch-scope';
import { CursorList } from '@shared/state/cursor-list';
import { ListSort } from '@shared/state/list-sort';
import { BranchSelectComponent } from '@shared/ui/branch-select/branch-select.component';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { CountCreateDialogComponent } from '../components/count-create-dialog.component';
import { CountStatus, StockCount } from '../data/models';
import { COUNT_STATUSES } from '../data/stock-count';
import { StockCountsApi } from '../data/stock-counts.api';

/** INV-04: physical counts of a branch. */
@Component({
  selector: 'app-stock-counts-page',
  imports: [
    FormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    SelectModule,
    TableModule,
    DateTzPipe,
    BranchSelectComponent,
    CountCreateDialogComponent,
    EmptyStateComponent,
    PageHeaderComponent,
    StatusTagComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'inventory.counts.title' | transloco"
      [subtitle]="'inventory.counts.subtitle' | transloco"
    >
      @if (canAdjust()) {
        <p-button
          icon="pi pi-plus"
          [label]="'inventory.counts.new' | transloco"
          data-testid="count-create"
          (onClick)="createOpen.set(true)"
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
        data-testid="counts-table"
      >
        <ng-template #header>
          <tr>
            <th pSortableColumn="number">
              {{ 'inventory.counts.code' | transloco }} <p-sort-icon field="number" />
            </th>
            <th pSortableColumn="created_at">
              {{ 'inventory.counts.date' | transloco }} <p-sort-icon field="created_at" />
            </th>
            <th>{{ 'inventory.counts.scope' | transloco }}</th>
            <th>{{ 'admin.common.statusLabel' | transloco }}</th>
            <th class="num">{{ 'inventory.counts.progress' | transloco }}</th>
            <th class="num">{{ 'inventory.counts.withDifference' | transloco }}</th>
          </tr>
        </ng-template>
        <ng-template #body let-c>
          <tr [attr.data-testid]="'count-row-' + c.code">
            <td [attr.data-label]="'inventory.counts.code' | transloco">
              <a [routerLink]="['/inventory/counts', c.id]">{{ c.code }}</a>
            </td>
            <td [attr.data-label]="'inventory.counts.date' | transloco">
              {{ c.created_at | dateTz }}
            </td>
            <td [attr.data-label]="'inventory.counts.scope' | transloco">
              {{ 'inventory.counts.scopes.' + c.scope | transloco }}
            </td>
            <td [attr.data-label]="'admin.common.statusLabel' | transloco">
              <app-status-tag
                [status]="c.status"
                [label]="'inventory.counts.status.' + c.status | transloco"
              />
            </td>
            <td class="num" [attr.data-label]="'inventory.counts.progress' | transloco">
              {{ c.lines_counted }} / {{ c.lines_total }}
            </td>
            <td class="num" [attr.data-label]="'inventory.counts.withDifference' | transloco">
              {{ c.lines_with_difference ?? '—' }}
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage
          ><tr>
            <td colspan="100" class="table-empty">
              @if (list.empty()) {
                <app-empty-state
                  icon="pi-clipboard"
                  [title]="'inventory.counts.empty' | transloco"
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

    <app-count-create-dialog
      [(visible)]="createOpen"
      [branchId]="scope.branchId()"
      (created)="onCreated($event)"
    />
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
export class StockCountsPage {
  private readonly api = inject(StockCountsApi);
  private readonly auth = inject(AuthStore);
  private readonly i18n = inject(TranslocoService);
  private readonly router = inject(Router);
  protected readonly scope = inject(BranchScope);

  protected readonly status = signal<CountStatus | ''>('');
  protected readonly createOpen = signal(false);
  protected readonly canAdjust = computed(() => this.auth.hasPermission('inventory.adjust'));

  /** Emits once the active language's dictionary is loaded (and again on each change), so labels never show keys. */
  private readonly lang = toSignal(this.i18n.selectTranslation());
  protected readonly statusOptions = computed(() => {
    this.lang();
    return (['', ...COUNT_STATUSES] as const).map((value) => ({
      value,
      label: this.i18n.translate(
        value ? `inventory.counts.status.${value}` : 'inventory.counts.allStatuses',
      ),
    }));
  });

  protected readonly list = new CursorList<StockCount>((cursor) =>
    this.api.list(this.scope.branchId(), this.status(), cursor, this.sort.param()),
  );
  protected readonly sort = new ListSort(['number', 'created_at'], () => this.list.reset());

  constructor() {
    effect(() => {
      this.scope.branchId();
      untracked(() => this.list.reset());
    });
  }

  protected onStatus(v: CountStatus | ''): void {
    this.status.set(v);
    this.list.reset();
  }

  protected onCreated(c: StockCount): void {
    void this.router.navigate(['/inventory/counts', c.id]);
  }
}
