// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { AuthStore } from '@core/auth/auth.store';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { QtyPipe } from '@shared/pipes/qty.pipe';
import { BranchScope } from '@shared/state/branch-scope';
import { CursorList } from '@shared/state/cursor-list';
import { ListSort } from '@shared/state/list-sort';
import { BranchSelectComponent } from '@shared/ui/branch-select/branch-select.component';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { MovementsDrawerComponent } from '../components/movements-drawer.component';
import { ThresholdDialogComponent } from '../components/threshold-dialog.component';
import { InventoryApi } from '../data/inventory.api';
import { StockLevel } from '../data/models';

/** INV-01 / INV-03: stock per variant in a branch, kardex and threshold override. */
@Component({
  selector: 'app-stock-page',
  imports: [
    FormsModule,
    TranslocoPipe,
    ButtonModule,
    IconFieldModule,
    InputIconModule,
    InputTextModule,
    MessageModule,
    TableModule,
    TagModule,
    ToggleSwitchModule,
    MoneyPipe,
    QtyPipe,
    BranchSelectComponent,
    EmptyStateComponent,
    PageHeaderComponent,
    MovementsDrawerComponent,
    ThresholdDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'inventory.stock.title' | transloco"
      [subtitle]="'inventory.stock.subtitle' | transloco"
    />

    <div class="toolbar filters">
      <app-branch-select />
      <p-iconfield class="filters__search">
        <p-inputicon class="pi pi-search" />
        <input
          pInputText
          type="search"
          [ngModel]="q()"
          (ngModelChange)="onSearch($event)"
          [placeholder]="'inventory.stock.search' | transloco"
          [attr.aria-label]="'inventory.stock.search' | transloco"
          data-testid="stock-search"
        />
      </p-iconfield>
      <div class="low-toggle">
        <p-toggleswitch
          [ngModel]="lowOnly()"
          (ngModelChange)="onLow($event)"
          inputId="stock-low-switch"
          data-testid="stock-low"
        />
        <label for="stock-low-switch">{{ 'inventory.stock.lowOnly' | transloco }}</label>
      </div>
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
        dataKey="variant_id"
        styleClass="stack-table"
        [loading]="list.loading()"
        data-testid="stock-table"
      >
        <ng-template #header>
          <tr>
            <th>{{ 'inventory.stock.sku' | transloco }}</th>
            <th>{{ 'inventory.stock.name' | transloco }}</th>
            <th class="num" pSortableColumn="on_hand">
              {{ 'inventory.stock.onHand' | transloco }} <p-sort-icon field="on_hand" />
            </th>
            <th class="num">{{ 'inventory.stock.reserved' | transloco }}</th>
            <th class="num">{{ 'inventory.stock.available' | transloco }}</th>
            <th class="num">{{ 'inventory.stock.avgCost' | transloco }}</th>
            <th class="num">{{ 'inventory.stock.threshold' | transloco }}</th>
            <th></th>
          </tr>
        </ng-template>
        <ng-template #body let-s>
          <tr [attr.data-testid]="'stock-row-' + s.sku">
            <td [attr.data-label]="'inventory.stock.sku' | transloco">
              <code>{{ s.sku }}</code>
            </td>
            <td [attr.data-label]="'inventory.stock.name' | transloco">
              {{ s.display_name }}
              @if (s.is_low) {
                <p-tag
                  severity="warn"
                  [value]="'inventory.stock.low' | transloco"
                  [attr.data-testid]="'stock-low-tag-' + s.sku"
                />
              }
            </td>
            <td
              class="num"
              [attr.data-label]="'inventory.stock.onHand' | transloco"
              [attr.data-testid]="'stock-onhand-' + s.sku"
            >
              {{ s.on_hand | qty }}
            </td>
            <td class="num" [attr.data-label]="'inventory.stock.reserved' | transloco">
              {{ s.reserved | qty }}
            </td>
            <td class="num" [attr.data-label]="'inventory.stock.available' | transloco">
              {{ s.available | qty }}
            </td>
            <td class="num" [attr.data-label]="'inventory.stock.avgCost' | transloco">
              {{ s.avg_cost | money }}
            </td>
            <td class="num" [attr.data-label]="'inventory.stock.threshold' | transloco">
              {{ s.threshold === null ? '—' : (s.threshold | qty) }}
              @if (s.threshold_override !== null) {
                <i
                  class="pi pi-sliders-h override"
                  [title]="'inventory.stock.overrideHint' | transloco"
                  [attr.aria-label]="'inventory.stock.overrideHint' | transloco"
                ></i>
              }
            </td>
            <td>
              <div class="row-actions">
                <p-button
                  icon="pi pi-history"
                  [text]="true"
                  severity="secondary"
                  [ariaLabel]="'inventory.stock.movements' | transloco"
                  [attr.data-testid]="'stock-movements-' + s.sku"
                  (onClick)="openMovements(s)"
                />
                @if (canSetThreshold()) {
                  <p-button
                    icon="pi pi-bell"
                    [text]="true"
                    severity="secondary"
                    [ariaLabel]="'inventory.stock.editThreshold' | transloco"
                    [attr.data-testid]="'stock-threshold-' + s.sku"
                    (onClick)="openThreshold(s)"
                  />
                }
              </div>
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage
          ><tr>
            <td colspan="100" class="table-empty">
              @if (list.empty()) {
                <app-empty-state
                  icon="pi-box"
                  [title]="'inventory.stock.empty' | transloco"
                  [description]="'inventory.stock.emptyHint' | transloco"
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

    <app-movements-drawer [(visible)]="drawerOpen" [level]="selected()" />
    <app-threshold-dialog
      [(visible)]="thresholdOpen"
      [level]="selected()"
      (saved)="onThresholdSaved($event)"
      (stale)="list.reset()"
    />
  `,
  styles: `
    .filters {
      align-items: center;
    }
    .filters__search {
      flex: 1 1 14rem;
    }
    .low-toggle {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .override {
      color: var(--p-primary-color);
      margin-left: 0.25rem;
    }
    .more {
      display: flex;
      justify-content: center;
      padding-top: 1rem;
    }
  `,
})
export class StockPage {
  private readonly api = inject(InventoryApi);
  private readonly auth = inject(AuthStore);
  private readonly scope = inject(BranchScope);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly q = signal('');
  protected readonly lowOnly = signal(false);
  protected readonly selected = signal<StockLevel | null>(null);
  protected readonly drawerOpen = signal(false);
  protected readonly thresholdOpen = signal(false);
  protected readonly canSetThreshold = computed(() =>
    this.auth.hasPermission('inventory.settings.update'),
  );

  protected readonly list = new CursorList<StockLevel>((cursor) =>
    this.api.stock({
      branchId: this.scope.branchId(),
      low: this.lowOnly(),
      q: this.q(),
      cursor,
      sort: this.sort.param(),
    }),
  );
  protected readonly sort = new ListSort(['on_hand', 'updated_at'], () => this.list.reset());

  private debounce: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.destroyRef.onDestroy(() => clearTimeout(this.debounce));
    effect(() => {
      this.scope.branchId();
      untracked(() => this.list.reset());
    });
  }

  protected onSearch(value: string): void {
    this.q.set(value);
    clearTimeout(this.debounce);
    this.debounce = setTimeout(() => this.list.reset(), 300);
  }
  protected onLow(value: boolean): void {
    this.lowOnly.set(value);
    this.list.reset();
  }
  protected openMovements(s: StockLevel): void {
    this.selected.set(s);
    this.drawerOpen.set(true);
  }
  protected openThreshold(s: StockLevel): void {
    this.selected.set(s);
    this.thresholdOpen.set(true);
  }
  protected onThresholdSaved(updated: StockLevel): void {
    // With "only low" on, the row may no longer qualify.
    if (this.lowOnly() && !updated.is_low)
      this.list.remove((x) => x.variant_id === updated.variant_id);
    else this.list.replace((x) => x.variant_id === updated.variant_id, updated);
  }
}
