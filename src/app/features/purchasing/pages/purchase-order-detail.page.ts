// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { TextareaModule } from 'primeng/textarea';
import { firstValueFrom } from 'rxjs';
import { isApiError, isTransientError } from '@core/api/problem';
import { AuthStore } from '@core/auth/auth.store';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { CalendarDayPipe } from '@shared/pipes/calendar-day.pipe';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { QtyPipe } from '@shared/pipes/qty.pipe';
import { BranchScope } from '@shared/state/branch-scope';
import { CursorList } from '@shared/state/cursor-list';
import { ConfirmService } from '@shared/ui/confirm.service';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { isZero } from '@shared/util/decimal';
import { GoodsReceiptsApi } from '../data/goods-receipts.api';
import { GoodsReceipt, PurchaseOrder } from '../data/models';
import { PURCHASE_LIMITS } from '../data/purchase-lines';
import { PurchaseOrdersApi } from '../data/purchase-orders.api';
import { SuppliersApi } from '../data/suppliers.api';
import { Supplier } from '../data/models';

type OrderAction = 'approve' | 'cancel' | 'close';

/**
 * COM-02/03: a purchase order with its lines (ordered, received, pending) and receipts. A draft is edited, approved
 * or cancelled; an approved order receives goods (a new receipt with everything pending), is cancelled while nothing
 * arrived, or closed by hand to give up what is still pending.
 */
@Component({
  selector: 'app-purchase-order-detail-page',
  imports: [
    FormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    InputTextModule,
    MessageModule,
    TableModule,
    TextareaModule,
    CalendarDayPipe,
    DateTzPipe,
    EmptyStateComponent,
    MoneyPipe,
    PageHeaderComponent,
    QtyPipe,
    StatusTagComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (loadError(); as e) {
      <p-message severity="error" data-testid="po-load-error">
        <span>{{ e }}</span>
        @if (!order()) {
          <p-button
            [label]="'purchasing.suppliers.retry' | transloco"
            [text]="true"
            size="small"
            (onClick)="reload()"
          />
        }
      </p-message>
    }
    @if (order(); as o) {
      <app-page-header [title]="o.code" [subtitle]="supplier()?.name ?? ''">
        <app-status-tag
          [status]="o.status"
          [label]="'purchasing.orders.statuses.' + o.status | transloco"
          data-testid="po-status"
        />
        <p-button
          icon="pi pi-arrow-left"
          severity="secondary"
          [text]="true"
          [label]="'purchasing.orders.back' | transloco"
          routerLink="/purchasing/orders"
        />
        @if (o.status === 'DRAFT' && canManage()) {
          <p-button
            icon="pi pi-pencil"
            severity="secondary"
            [label]="'common.edit' | transloco"
            [disabled]="busy()"
            [routerLink]="['/purchasing/orders', o.id, 'edit']"
            data-testid="po-edit"
          />
        }
        @if (o.status === 'DRAFT' && canApprove()) {
          <p-button
            icon="pi pi-check"
            [label]="'purchasing.orders.approve' | transloco"
            [disabled]="busy()"
            data-testid="po-approve"
            (onClick)="act(o, 'approve')"
          />
        }
        @if (receivable() && canReceive()) {
          <p-button
            icon="pi pi-box"
            [label]="'purchasing.orders.receive' | transloco"
            [disabled]="busy()"
            data-testid="po-receive"
            (onClick)="openReceive()"
          />
        }
        @if (receivable() && canManage()) {
          <p-button
            icon="pi pi-lock"
            severity="secondary"
            [outlined]="true"
            [label]="'purchasing.orders.close' | transloco"
            [disabled]="busy()"
            data-testid="po-close"
            (onClick)="act(o, 'close')"
          />
        }
        @if (cancellable() && canManage()) {
          <p-button
            icon="pi pi-times"
            severity="danger"
            [outlined]="true"
            [label]="'purchasing.orders.cancel' | transloco"
            [disabled]="busy()"
            data-testid="po-cancel"
            (onClick)="act(o, 'cancel')"
          />
        }
      </app-page-header>

      <section class="panel">
        <dl>
          <div>
            <dt>{{ 'purchasing.orders.supplier' | transloco }}</dt>
            <dd>
              @if (supplier(); as s) {
                <a [routerLink]="['/purchasing/suppliers', s.id]">{{ s.name }}</a>
              } @else {
                —
              }
            </dd>
          </div>
          @if (branchName(o.branch_id); as b) {
            <div>
              <dt>{{ 'purchasing.orders.branch' | transloco }}</dt>
              <dd>{{ b }}</dd>
            </div>
          }
          <div>
            <dt>{{ 'purchasing.orders.createdAt' | transloco }}</dt>
            <dd>{{ o.created_at | dateTz }}</dd>
          </div>
          <div>
            <dt>{{ 'purchasing.orders.expectedAt' | transloco }}</dt>
            <dd>{{ (o.expected_at | calendarDay) || '—' }}</dd>
          </div>
          @if (o.approved_at) {
            <div>
              <dt>{{ 'purchasing.orders.approvedAt' | transloco }}</dt>
              <dd>{{ o.approved_at | dateTz }}</dd>
            </div>
          }
          @if (o.closed_at) {
            <div>
              <dt>{{ 'purchasing.orders.closedAt' | transloco }}</dt>
              <dd>{{ o.closed_at | dateTz }}</dd>
            </div>
          }
          @if (o.cancelled_at) {
            <div>
              <dt>{{ 'purchasing.orders.cancelledAt' | transloco }}</dt>
              <dd>{{ o.cancelled_at | dateTz }}</dd>
            </div>
          }
          <div>
            <dt>{{ 'purchasing.orders.subtotal' | transloco }}</dt>
            <dd data-testid="po-subtotal">{{ o.subtotal | money }}</dd>
          </div>
          @if (o.note) {
            <div class="wide">
              <dt>{{ 'purchasing.orders.note' | transloco }}</dt>
              <dd class="notes">{{ o.note }}</dd>
            </div>
          }
        </dl>
      </section>

      <section class="panel block">
        <h2>{{ 'purchasing.lines.title' | transloco }}</h2>
        <p-table [value]="o.lines" dataKey="id" styleClass="stack-table" data-testid="po-lines">
          <ng-template #header>
            <tr>
              <th>{{ 'purchasing.lines.sku' | transloco }}</th>
              <th>{{ 'purchasing.lines.name' | transloco }}</th>
              <th class="num">{{ 'purchasing.lines.ordered' | transloco }}</th>
              <th class="num">{{ 'purchasing.lines.received' | transloco }}</th>
              <th class="num">{{ 'purchasing.lines.pending' | transloco }}</th>
              <th class="num">{{ 'purchasing.lines.unitCost' | transloco }}</th>
            </tr>
          </ng-template>
          <ng-template #body let-l>
            <tr [attr.data-testid]="'po-line-' + l.sku">
              <td [attr.data-label]="'purchasing.lines.sku' | transloco">
                <code>{{ l.sku }}</code>
              </td>
              <td [attr.data-label]="'purchasing.lines.name' | transloco">{{ l.display_name }}</td>
              <td class="num" [attr.data-label]="'purchasing.lines.ordered' | transloco">
                {{ l.quantity_ordered | qty }}
              </td>
              <td
                class="num"
                [attr.data-label]="'purchasing.lines.received' | transloco"
                [attr.data-testid]="'po-line-received-' + l.sku"
              >
                {{ l.quantity_received | qty }}
              </td>
              <td
                class="num"
                [attr.data-label]="'purchasing.lines.pending' | transloco"
                [attr.data-testid]="'po-line-pending-' + l.sku"
              >
                {{ l.quantity_pending | qty }}
              </td>
              <td class="num" [attr.data-label]="'purchasing.lines.unitCost' | transloco">
                {{ l.unit_cost | money }}
              </td>
            </tr>
          </ng-template>
        </p-table>
      </section>

      @if (o.status !== 'DRAFT') {
        <section class="panel block" data-testid="po-receipts">
          <h2>{{ 'purchasing.receipts.title' | transloco }}</h2>
          @if (receipts.error()) {
            <p-message severity="error">{{ 'admin.common.loadError' | transloco }}</p-message>
          }
          <p-table
            [value]="receipts.items()"
            dataKey="id"
            styleClass="stack-table"
            [loading]="receipts.loading()"
          >
            <ng-template #header>
              <tr>
                <th>{{ 'purchasing.receipts.code' | transloco }}</th>
                <th>{{ 'purchasing.receipts.receivedAt' | transloco }}</th>
                <th>{{ 'purchasing.receipts.invoice' | transloco }}</th>
                <th>{{ 'purchasing.receipts.status' | transloco }}</th>
                <th class="num">{{ 'purchasing.receipts.total' | transloco }}</th>
              </tr>
            </ng-template>
            <ng-template #body let-r>
              <tr>
                <td [attr.data-label]="'purchasing.receipts.code' | transloco">
                  <a [routerLink]="['/purchasing/receipts', r.id]">{{ r.code }}</a>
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
                  @if (!receipts.loading()) {
                    <app-empty-state
                      icon="pi-box"
                      [title]="'purchasing.orders.noReceipts' | transloco"
                    />
                  }
                </td></tr
            ></ng-template>
          </p-table>
          @if (receipts.hasMore()) {
            <div class="more">
              <p-button
                [label]="'common.loadMore' | transloco"
                severity="secondary"
                [outlined]="true"
                [loading]="receipts.loading()"
                (onClick)="receipts.loadMore()"
              />
            </div>
          }
        </section>
      }

      <p-dialog
        [(visible)]="receiveOpen"
        [modal]="true"
        [header]="'purchasing.orders.receiveTitle' | transloco: { code: o.code }"
        [style]="{ width: '30rem' }"
        [breakpoints]="breakpoints"
        [closable]="!busy()"
        [closeOnEscape]="!busy()"
      >
        <form class="form-stack" (ngSubmit)="receive(o)">
          <p class="field-hint">{{ 'purchasing.orders.receiveHint' | transloco }}</p>
          <div class="form-field">
            <label for="po-invoice">{{ 'purchasing.receipts.invoice' | transloco }}</label>
            <input
              pInputText
              id="po-invoice"
              name="invoice"
              autocomplete="off"
              [maxlength]="limits.invoiceNumber"
              [ngModel]="invoice()"
              (ngModelChange)="invoice.set($event)"
              data-testid="po-receive-invoice"
            />
          </div>
          <div class="form-field">
            <label for="po-receive-note">{{ 'purchasing.receipts.note' | transloco }}</label>
            <textarea
              pTextarea
              id="po-receive-note"
              name="note"
              rows="2"
              [maxlength]="limits.note"
              [ngModel]="receiveNote()"
              (ngModelChange)="receiveNote.set($event)"
            ></textarea>
          </div>
          <div class="actions">
            <p-button
              type="button"
              severity="secondary"
              [outlined]="true"
              [label]="'common.cancel' | transloco"
              [disabled]="busy()"
              (onClick)="receiveOpen.set(false)"
            />
            <p-button
              type="submit"
              [label]="'purchasing.orders.receiveStart' | transloco"
              [loading]="busy()"
              data-testid="po-receive-start"
            />
          </div>
        </form>
      </p-dialog>
    }
  `,
  styles: `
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
    .notes {
      white-space: pre-line;
    }
    .block {
      margin-top: 1rem;
    }
    h2 {
      margin: 0 0 0.5rem;
      font-size: 1.05rem;
    }
    .num {
      text-align: right;
    }
    .more {
      display: flex;
      justify-content: center;
      padding-top: 0.75rem;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class PurchaseOrderDetailPage {
  private readonly api = inject(PurchaseOrdersApi);
  private readonly receiptsApi = inject(GoodsReceiptsApi);
  private readonly suppliersApi = inject(SuppliersApi);
  private readonly auth = inject(AuthStore);
  private readonly scope = inject(BranchScope);
  private readonly router = inject(Router);
  private readonly toast = inject(MessageService);
  private readonly confirm = inject(ConfirmService);
  private readonly i18n = inject(TranslocoService);

  /** Route param `:id`. */
  readonly id = input.required<string>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly limits = PURCHASE_LIMITS;
  protected readonly order = signal<PurchaseOrder | null>(null);
  protected readonly supplier = signal<Supplier | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly receiveOpen = signal(false);
  protected readonly invoice = signal('');
  protected readonly receiveNote = signal('');

  protected readonly canManage = computed(() =>
    this.auth.hasPermission('purchasing.orders.manage'),
  );
  protected readonly canApprove = computed(() =>
    this.auth.hasPermission('purchasing.orders.approve'),
  );
  protected readonly canReceive = computed(() =>
    this.auth.hasPermission('purchasing.receipts.create'),
  );
  protected readonly receivable = computed(() => {
    const s = this.order()?.status;
    return s === 'APPROVED' || s === 'PARTIALLY_RECEIVED';
  });
  /** A draft, or an approved order nothing was received against (otherwise it is closed instead). */
  protected readonly cancellable = computed(() => {
    const o = this.order();
    if (!o) return false;
    if (o.status === 'DRAFT') return true;
    return o.status === 'APPROVED' && o.lines.every((l) => isZero(l.quantity_received));
  });

  protected readonly receipts = new CursorList<GoodsReceipt>((cursor) =>
    this.receiptsApi.list({ purchase_order_id: this.id(), cursor }),
  );

  /** The page was left: a confirmation accepted later sends nothing. */
  private destroyed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    this.scope.ensureLoaded();
    effect(() => {
      this.id();
      untracked(() => {
        this.order.set(null);
        this.supplier.set(null);
        this.loadError.set(null);
        this.receiveOpen.set(false);
        void this.reload();
        this.receipts.reset();
      });
    });
  }

  protected branchName(id: string): string | null {
    return this.scope.branches().find((b) => b.id === id)?.name ?? null;
  }

  /** Reads the order again; `clearOnError` drops it (and its actions) when the read fails. */
  protected async reload(clearOnError = false): Promise<void> {
    const id = this.id();
    try {
      const o = await firstValueFrom(this.api.get(id));
      if (id !== this.id()) return;
      this.show(o);
      this.loadError.set(null);
    } catch (e) {
      if (id !== this.id()) return;
      if (clearOnError || (isApiError(e) && e.status === 404)) this.order.set(null);
      this.loadError.set(apiErrorMessage(this.i18n, e));
    }
  }

  private show(o: PurchaseOrder): void {
    this.order.set(o);
    if (this.supplier()?.id !== o.supplier_id) {
      // The name is a nicety: without it the header shows the code alone.
      firstValueFrom(this.suppliersApi.get(o.supplier_id))
        .then((s) => {
          if (this.order()?.supplier_id === s.id) this.supplier.set(s);
        })
        .catch(() => undefined);
    }
  }

  protected async act(o: PurchaseOrder, action: OrderAction): Promise<void> {
    const ok = await this.confirm.ask({
      message: this.i18n.translate(`purchasing.orders.${action}Confirm`, { code: o.code }),
      danger: action !== 'approve',
      acceptLabel: this.i18n.translate(`purchasing.orders.${action}`),
    });
    // Accepted after leaving the order, or after it changed: nothing is sent.
    if (!ok || this.destroyed || this.order()?.id !== o.id || this.order()?.version !== o.version)
      return;
    await this.run(async () => {
      const updated = await firstValueFrom(this.api[action](o.id, o.version));
      if (updated.id !== this.id()) return;
      this.show(updated);
      this.receipts.reset();
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate(`purchasing.orders.done.${action}`),
        life: 3000,
      });
    });
  }

  protected openReceive(): void {
    this.invoice.set('');
    this.receiveNote.set('');
    this.receiveOpen.set(true);
  }

  /** A DRAFT receipt with everything still pending at the order cost; it is reviewed and posted on its page. */
  protected async receive(o: PurchaseOrder): Promise<void> {
    await this.run(async () => {
      const invoice = this.invoice().trim();
      const note = this.receiveNote().trim();
      const r = await firstValueFrom(
        this.receiptsApi.create({
          purchase_order_id: o.id,
          ...(invoice ? { supplier_invoice_number: invoice } : {}),
          ...(note ? { note } : {}),
        }),
      );
      this.receiveOpen.set(false);
      await this.router.navigate(['/purchasing/receipts', r.id]);
    });
  }

  /**
   * Runs an action on the order. A version conflict or an unknown outcome reloads it, and the actions stay disabled
   * until that read settles; if it fails, the order is cleared (with a retry) instead of staying actionable.
   */
  private async run(action: () => Promise<void>): Promise<void> {
    if (this.busy()) return;
    const id = this.id();
    this.busy.set(true);
    try {
      await action();
    } catch (e) {
      if (id !== this.id()) return;
      if (isVersionConflict(e)) {
        this.toast.add({ severity: 'warn', summary: this.i18n.translate('admin.common.stale') });
        await this.reload(true);
      } else {
        this.toast.add({ severity: 'error', summary: apiErrorMessage(this.i18n, e), life: 6000 });
        if (isTransientError(e) || (isApiError(e) && e.status === 409)) {
          // A receipt may have been created, or the order changed status meanwhile.
          this.receipts.reset();
          await this.reload(true);
        }
      }
    } finally {
      this.busy.set(false);
    }
  }
}
