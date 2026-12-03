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
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { TextareaModule } from 'primeng/textarea';
import { firstValueFrom } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { QtyPipe } from '@shared/pipes/qty.pipe';
import { BranchScope } from '@shared/state/branch-scope';
import { CursorList } from '@shared/state/cursor-list';
import { ListSort } from '@shared/state/list-sort';
import { BranchSelectComponent } from '@shared/ui/branch-select/branch-select.component';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { InventoryApi } from '../data/inventory.api';
import { DiscrepancyStatus, StockDiscrepancy } from '../data/models';

/** INV-02: shortages left by offline sales; resolve them with a note. */
@Component({
  selector: 'app-discrepancies-page',
  imports: [
    FormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    MessageModule,
    SelectModule,
    TableModule,
    TextareaModule,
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
      [title]="'inventory.discrepancies.title' | transloco"
      [subtitle]="'inventory.discrepancies.subtitle' | transloco"
    />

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
        data-testid="discrepancies-table"
      >
        <ng-template #header>
          <tr>
            <th>{{ 'inventory.stock.sku' | transloco }}</th>
            <th>{{ 'inventory.stock.name' | transloco }}</th>
            <th class="num">{{ 'inventory.discrepancies.short' | transloco }}</th>
            <th>{{ 'inventory.discrepancies.sale' | transloco }}</th>
            <th pSortableColumn="created_at">
              {{ 'inventory.adjustments.date' | transloco }} <p-sort-icon field="created_at" />
            </th>
            <th>{{ 'admin.common.statusLabel' | transloco }}</th>
            <th></th>
          </tr>
        </ng-template>
        <ng-template #body let-d>
          <tr [attr.data-testid]="'discrepancy-row-' + d.sku">
            <td [attr.data-label]="'inventory.stock.sku' | transloco">
              <code>{{ d.sku }}</code>
            </td>
            <td [attr.data-label]="'inventory.stock.name' | transloco">{{ d.display_name }}</td>
            <td class="num" [attr.data-label]="'inventory.discrepancies.short' | transloco">
              {{ d.quantity_short | qty }}
            </td>
            <td [attr.data-label]="'inventory.discrepancies.sale' | transloco">
              @if (d.sale_id) {
                <a [routerLink]="'/sales/' + d.sale_id">{{ d.sale_id.slice(0, 8) }}</a>
              } @else {
                —
              }
            </td>
            <td [attr.data-label]="'inventory.adjustments.date' | transloco">
              {{ d.created_at | dateTz }}
            </td>
            <td [attr.data-label]="'admin.common.statusLabel' | transloco">
              <app-status-tag
                [status]="d.status"
                [label]="'inventory.discrepancies.status.' + d.status | transloco"
              />
              @if (d.resolution_note) {
                <small class="field-hint"> {{ d.resolution_note }}</small>
              }
            </td>
            <td>
              @if (d.status === 'OPEN' && canResolve()) {
                <div class="row-actions">
                  <p-button
                    icon="pi pi-check"
                    [text]="true"
                    [label]="'inventory.discrepancies.resolve' | transloco"
                    [attr.data-testid]="'discrepancy-resolve-' + d.sku"
                    (onClick)="openResolve(d)"
                  />
                </div>
              }
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage
          ><tr>
            <td colspan="100" class="table-empty">
              @if (list.empty()) {
                <app-empty-state
                  icon="pi-check-circle"
                  [title]="'inventory.discrepancies.empty' | transloco"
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

    <p-dialog
      [(visible)]="dialogOpen"
      [modal]="true"
      [header]="'inventory.discrepancies.resolve' | transloco"
      [style]="{ width: '30rem' }"
      [breakpoints]="breakpoints"
    >
      <div class="form-stack">
        @if (error()) {
          <p-message severity="error">{{ error() }}</p-message>
        }
        <div class="form-field">
          <label for="res-note">{{ 'inventory.discrepancies.note' | transloco }}</label>
          <textarea
            pTextarea
            id="res-note"
            rows="3"
            maxlength="500"
            [(ngModel)]="note"
            data-testid="resolve-note"
          ></textarea>
          <small class="field-hint">{{ 'inventory.discrepancies.noteHint' | transloco }}</small>
        </div>
        <div class="actions">
          <p-button
            severity="secondary"
            [outlined]="true"
            [label]="'common.cancel' | transloco"
            (onClick)="dialogOpen.set(false)"
          />
          <p-button
            [label]="'inventory.discrepancies.resolve' | transloco"
            [loading]="busy()"
            data-testid="resolve-confirm"
            (onClick)="resolve()"
          />
        </div>
      </div>
    </p-dialog>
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
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class DiscrepanciesPage {
  private readonly api = inject(InventoryApi);
  private readonly auth = inject(AuthStore);
  private readonly i18n = inject(TranslocoService);
  private readonly toast = inject(MessageService);
  private readonly scope = inject(BranchScope);

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly status = signal<DiscrepancyStatus>('OPEN');
  protected readonly dialogOpen = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected note = '';
  private target: StockDiscrepancy | null = null;

  protected readonly canResolve = computed(() => this.auth.hasPermission('inventory.adjust'));
  protected readonly statusOptions = computed(() =>
    (['OPEN', 'RESOLVED'] as const).map((value) => ({
      value,
      label: this.i18n.translate(`inventory.discrepancies.status.${value}`),
    })),
  );

  protected readonly list = new CursorList<StockDiscrepancy>((cursor) =>
    this.api.discrepancies(this.scope.branchId(), this.status(), cursor, this.sort.param()),
  );
  protected readonly sort = new ListSort(['created_at'], () => this.list.reset());

  constructor() {
    effect(() => {
      this.scope.branchId();
      untracked(() => this.list.reset());
    });
  }

  protected onStatus(s: DiscrepancyStatus): void {
    this.status.set(s);
    this.list.reset();
  }

  protected openResolve(d: StockDiscrepancy): void {
    this.target = d;
    this.note = '';
    this.error.set(null);
    this.dialogOpen.set(true);
  }

  protected async resolve(): Promise<void> {
    const d = this.target;
    if (!d || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.resolveDiscrepancy(d.id, this.note.trim() || null));
      this.list.remove((x) => x.id === d.id);
      this.dialogOpen.set(false);
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('inventory.discrepancies.resolved'),
        life: 3000,
      });
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.busy.set(false);
    }
  }
}
