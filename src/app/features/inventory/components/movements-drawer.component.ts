// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  model,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { DrawerModule } from 'primeng/drawer';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { firstValueFrom } from 'rxjs';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { QtyPipe } from '@shared/pipes/qty.pipe';
import { CursorList } from '@shared/state/cursor-list';
import { ListSort } from '@shared/state/list-sort';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { InventoryApi } from '../data/inventory.api';
import { MovementType, StockLevel, StockMovement } from '../data/models';

type Severity = 'success' | 'info' | 'warn' | 'danger' | 'secondary';

const SEVERITY: Record<MovementType, Severity> = {
  INITIAL: 'info',
  SALE: 'danger',
  SALE_VOID: 'success',
  RETURN: 'success',
  ADJUSTMENT_IN: 'success',
  ADJUSTMENT_OUT: 'danger',
  COUNT_ADJUST: 'warn',
  TRANSFER_OUT: 'danger',
  TRANSFER_IN: 'success',
  PURCHASE_RECEIPT: 'success',
  MODIFIER_CONSUMPTION: 'danger',
};

/** INV-01: kardex of one variant in a branch (newest first, cursor paginated). */
@Component({
  selector: 'app-movements-drawer',
  imports: [
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    DrawerModule,
    MessageModule,
    TableModule,
    TagModule,
    DateTzPipe,
    MoneyPipe,
    QtyPipe,
    EmptyStateComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-drawer
      [(visible)]="visible"
      position="right"
      [style]="{ width: 'min(60rem, 100vw)' }"
      [header]="drawerTitle()"
    >
      @if (list.error()) {
        <p-message severity="error">{{ 'admin.common.loadError' | transloco }}</p-message>
      }
      <p-table
        [value]="list.items()"
        [lazy]="true"
        [lazyLoadOnInit]="false"
        (onLazyLoad)="sort.apply($event)"
        dataKey="id"
        styleClass="stack-table"
        [loading]="list.loading()"
        data-testid="movements-table"
      >
        <ng-template #header>
          <tr>
            <th pSortableColumn="created_at">
              {{ 'inventory.movements.date' | transloco }} <p-sort-icon field="created_at" />
            </th>
            <th>{{ 'inventory.movements.type' | transloco }}</th>
            <th class="num">{{ 'inventory.movements.quantity' | transloco }}</th>
            <th class="num">{{ 'inventory.movements.unitCost' | transloco }}</th>
            <th class="num">{{ 'inventory.movements.balance' | transloco }}</th>
            <th>{{ 'inventory.movements.source' | transloco }}</th>
            <th>{{ 'inventory.movements.reason' | transloco }}</th>
            <th>{{ 'inventory.movements.user' | transloco }}</th>
          </tr>
        </ng-template>
        <ng-template #body let-m>
          <tr [attr.data-testid]="'movement-row-' + m.type">
            <td [attr.data-label]="'inventory.movements.date' | transloco">
              {{ m.created_at | dateTz }}
            </td>
            <td [attr.data-label]="'inventory.movements.type' | transloco">
              <p-tag
                [value]="'inventory.movementType.' + m.type | transloco"
                [severity]="severity(m)"
              />
              @if (m.offline_origin) {
                <p-tag
                  severity="warn"
                  [rounded]="true"
                  icon="pi pi-wifi"
                  [value]="'inventory.movements.offline' | transloco"
                />
              }
            </td>
            <td
              class="num qty"
              [class.neg]="isNegative(m)"
              [attr.data-label]="'inventory.movements.quantity' | transloco"
              data-testid="movement-quantity"
            >
              {{ isNegative(m) ? '' : '+' }}{{ m.quantity | qty }}
            </td>
            <td class="num" [attr.data-label]="'inventory.movements.unitCost' | transloco">
              {{ m.unit_cost | money }}
            </td>
            <td
              class="num"
              [attr.data-label]="'inventory.movements.balance' | transloco"
              data-testid="movement-balance"
            >
              {{ m.balance_after | qty }}
            </td>
            <td [attr.data-label]="'inventory.movements.source' | transloco">
              @if (sourceLink(m); as link) {
                <a [routerLink]="link">{{ 'inventory.source.' + m.source_type | transloco }}</a>
              } @else {
                {{ m.source_type ? ('inventory.source.' + m.source_type | transloco) : '—' }}
              }
            </td>
            <td [attr.data-label]="'inventory.movements.reason' | transloco">
              {{ reasonName(m.reason_code) }}
              @if (m.note) {
                <small class="field-hint"> {{ m.note }}</small>
              }
            </td>
            <td [attr.data-label]="'inventory.movements.user' | transloco">
              <span [title]="m.created_by ?? ''">{{
                m.created_by ? m.created_by.slice(0, 8) : '—'
              }}</span>
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage
          ><tr>
            <td colspan="100" class="table-empty">
              @if (list.empty()) {
                <app-empty-state
                  icon="pi-history"
                  [title]="'inventory.movements.empty' | transloco"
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
    </p-drawer>
  `,
  styles: `
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .qty {
      color: var(--app-success-text);
      font-weight: 600;
    }
    .qty.neg {
      color: var(--app-danger-text);
    }
    .more {
      display: flex;
      justify-content: center;
      padding-top: 1rem;
    }
  `,
})
export class MovementsDrawerComponent {
  private readonly api = inject(InventoryApi);

  readonly visible = model(false);
  readonly level = input<StockLevel | null>(null);

  private readonly reasons = signal<Record<string, string>>({});

  protected readonly list = new CursorList<StockMovement>((cursor) => {
    const l = this.level();
    return this.api.movements(l?.variant_id ?? '', l?.branch_id ?? null, cursor, this.sort.param());
  });
  protected readonly sort = new ListSort(['created_at'], () => this.list.reset());

  constructor() {
    effect(() => {
      const open = this.visible();
      const l = this.level();
      if (!open || !l) return;
      untracked(() => {
        this.list.reset();
        void firstValueFrom(this.api.reasons())
          .then((rs) => this.reasons.set(Object.fromEntries(rs.map((r) => [r.code, r.name]))))
          .catch(() => undefined);
      });
    });
  }

  protected drawerTitle(): string {
    const l = this.level();
    return l ? `${l.sku} — ${l.display_name}` : '';
  }
  protected isNegative(m: StockMovement): boolean {
    return m.quantity.startsWith('-');
  }
  protected severity(m: StockMovement): Severity {
    return SEVERITY[m.type] ?? 'secondary';
  }
  protected reasonName(code: string | null): string {
    return code ? (this.reasons()[code] ?? code) : '—';
  }
  protected sourceLink(m: StockMovement): string[] | null {
    if (!m.source_id) return null;
    if (m.source_type === 'ADJUSTMENT') return ['/inventory/adjustments', m.source_id];
    if (m.source_type === 'SALE') return ['/sales', m.source_id];
    return null;
  }
}
