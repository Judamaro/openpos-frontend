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
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { firstValueFrom, throwError } from 'rxjs';
import { isApiError, isTransientError } from '@core/api/problem';
import { AuthStore } from '@core/auth/auth.store';
import { OverrideService } from '@core/override/override.service';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { QtyPipe } from '@shared/pipes/qty.pipe';
import { BranchScope } from '@shared/state/branch-scope';
import { ConfirmService } from '@shared/ui/confirm.service';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { SubmitAttempt } from '@shared/util/submit-attempt';
import { PurchaseLinesEditorComponent } from '../components/purchase-lines-editor.component';
import { GoodsReceiptsApi } from '../data/goods-receipts.api';
import { GoodsReceipt, OverReceiptLine, PurchaseOrder, Supplier } from '../data/models';
import {
  LineDraft,
  lineIssues,
  linesChanged,
  receiptLineDrafts,
  toReceiptLines,
  tooManyLines,
} from '../data/purchase-lines';
import { PurchaseOrdersApi } from '../data/purchase-orders.api';
import { SuppliersApi } from '../data/suppliers.api';

/** A line received above what its order line still had pending (OVER_RECEIPT_NOT_ALLOWED). */
interface OverLine {
  sku: string;
  received: string;
  pending: string;
}

/**
 * COM-03: a goods receipt. A DRAFT one adjusts what arrived (quantity and cost per line; on a direct receipt also
 * which variants), then is posted: the goods enter the stock at the line cost, the order and the supplier's last cost
 * are updated. Receiving more than an order line has pending needs `purchasing.receipts.over_receive` or a
 * supervisor's authorization. A draft can be cancelled; a posted receipt is corrected with a stock adjustment.
 */
@Component({
  selector: 'app-goods-receipt-detail-page',
  imports: [
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    TableModule,
    DateTzPipe,
    MoneyPipe,
    PageHeaderComponent,
    PurchaseLinesEditorComponent,
    QtyPipe,
    StatusTagComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (loadError(); as e) {
      <p-message severity="error" data-testid="gr-load-error">
        <span>{{ e }}</span>
        @if (!receipt()) {
          <p-button
            [label]="'purchasing.suppliers.retry' | transloco"
            [text]="true"
            size="small"
            (onClick)="reload()"
          />
        }
      </p-message>
    }
    @if (receipt(); as r) {
      <app-page-header [title]="r.code" [subtitle]="supplier()?.name ?? ''">
        <app-status-tag
          [status]="r.status"
          [label]="'purchasing.receipts.statuses.' + r.status | transloco"
          data-testid="gr-status"
        />
        <p-button
          icon="pi pi-arrow-left"
          severity="secondary"
          [text]="true"
          [label]="'purchasing.receipts.back' | transloco"
          routerLink="/purchasing/receipts"
        />
        @if (r.status === 'DRAFT' && canPost()) {
          <p-button
            icon="pi pi-check"
            [label]="'purchasing.receipts.post' | transloco"
            [disabled]="busy() || dirty()"
            data-testid="gr-post"
            (onClick)="post(r)"
          />
        }
        @if (r.status === 'DRAFT' && canEdit()) {
          <p-button
            icon="pi pi-times"
            severity="danger"
            [outlined]="true"
            [label]="'purchasing.receipts.cancel' | transloco"
            [disabled]="busy()"
            data-testid="gr-cancel"
            (onClick)="cancel(r)"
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
          <div>
            <dt>{{ 'purchasing.receipts.origin' | transloco }}</dt>
            <dd>
              @if (r.purchase_order_id) {
                <a
                  [routerLink]="['/purchasing/orders', r.purchase_order_id]"
                  data-testid="gr-order"
                  >{{ order()?.code ?? ('purchasing.receipts.fromOrder' | transloco) }}</a
                >
              } @else {
                {{ 'purchasing.receipts.direct' | transloco }}
              }
            </dd>
          </div>
          @if (branchName(r.branch_id); as b) {
            <div>
              <dt>{{ 'purchasing.orders.branch' | transloco }}</dt>
              <dd>{{ b }}</dd>
            </div>
          }
          <div>
            <dt>{{ 'purchasing.receipts.receivedAt' | transloco }}</dt>
            <dd>{{ r.received_at | dateTz }}</dd>
          </div>
          <div>
            <dt>{{ 'purchasing.receipts.invoice' | transloco }}</dt>
            <dd>{{ r.supplier_invoice_number ?? '—' }}</dd>
          </div>
          @if (r.posted_at) {
            <div>
              <dt>{{ 'purchasing.receipts.postedAt' | transloco }}</dt>
              <dd>{{ r.posted_at | dateTz }}</dd>
            </div>
          }
          @if (r.cancelled_at) {
            <div>
              <dt>{{ 'purchasing.receipts.cancelledAt' | transloco }}</dt>
              <dd>{{ r.cancelled_at | dateTz }}</dd>
            </div>
          }
          <div>
            <dt>{{ 'purchasing.receipts.total' | transloco }}</dt>
            <dd data-testid="gr-total">{{ r.total | money }}</dd>
          </div>
          @if (r.authorized_by) {
            <div>
              <dt>{{ 'purchasing.receipts.overReceived' | transloco }}</dt>
              <dd>{{ 'purchasing.receipts.overAuthorized' | transloco }}</dd>
            </div>
          }
          @if (r.note) {
            <div class="wide">
              <dt>{{ 'purchasing.receipts.note' | transloco }}</dt>
              <dd class="notes">{{ r.note }}</dd>
            </div>
          }
        </dl>
      </section>

      @if (error(); as e) {
        <p-message severity="error" styleClass="block" data-testid="gr-error">
          <div>
            <span>{{ e }}</span>
            @if (overLines().length) {
              <ul>
                @for (l of overLines(); track l.sku) {
                  <li>
                    {{
                      'purchasing.receipts.overLine'
                        | transloco
                          : { sku: l.sku, received: (l.received | qty), pending: (l.pending | qty) }
                    }}
                  </li>
                }
              </ul>
            }
          </div>
        </p-message>
      }

      <section class="panel block">
        <h2>{{ 'purchasing.lines.title' | transloco }}</h2>
        @if (editable()) {
          <p class="field-hint">
            {{
              (r.purchase_order_id
                ? 'purchasing.receipts.editOrderHint'
                : 'purchasing.receipts.editDirectHint'
              ) | transloco
            }}
          </p>
          <app-purchase-lines-editor
            [(lines)]="lines"
            [allowZero]="!!r.purchase_order_id"
            [canAdd]="!r.purchase_order_id"
            [canRemove]="!r.purchase_order_id"
            [pending]="pending()"
            [showErrors]="true"
            [disabled]="busy()"
            [costPlaceholder]="
              r.purchase_order_id ? 'purchasing.lines.costOrder' : 'purchasing.lines.costProposed'
            "
          />
          <div class="actions">
            @if (dirty()) {
              <small class="field-hint">{{ 'purchasing.receipts.unsaved' | transloco }}</small>
              <p-button
                severity="secondary"
                [outlined]="true"
                [label]="'purchasing.receipts.discard' | transloco"
                [disabled]="busy()"
                (onClick)="discard(r)"
              />
            }
            <p-button
              icon="pi pi-save"
              [label]="'purchasing.receipts.saveLines' | transloco"
              [disabled]="!dirty() || invalid()"
              [loading]="busy()"
              data-testid="gr-save-lines"
              (onClick)="saveLines(r)"
            />
          </div>
        } @else {
          <p-table [value]="r.lines" dataKey="id" styleClass="stack-table" data-testid="gr-lines">
            <ng-template #header>
              <tr>
                <th>{{ 'purchasing.lines.sku' | transloco }}</th>
                <th>{{ 'purchasing.lines.name' | transloco }}</th>
                <th class="num">{{ 'purchasing.lines.quantity' | transloco }}</th>
                <th class="num">{{ 'purchasing.lines.unitCost' | transloco }}</th>
              </tr>
            </ng-template>
            <ng-template #body let-l>
              <tr [attr.data-testid]="'gr-line-' + l.sku">
                <td [attr.data-label]="'purchasing.lines.sku' | transloco">
                  <code>{{ l.sku }}</code>
                </td>
                <td [attr.data-label]="'purchasing.lines.name' | transloco">
                  {{ l.display_name }}
                </td>
                <td class="num" [attr.data-label]="'purchasing.lines.quantity' | transloco">
                  {{ l.quantity | qty }}
                </td>
                <td class="num" [attr.data-label]="'purchasing.lines.unitCost' | transloco">
                  {{ l.unit_cost | money }}
                </td>
              </tr>
            </ng-template>
          </p-table>
        }
      </section>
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
    :host ::ng-deep .block.p-message {
      margin-top: 1rem;
    }
    ul {
      margin: 0.25rem 0 0;
      padding-left: 1.25rem;
    }
    h2 {
      margin: 0 0 0.5rem;
      font-size: 1.05rem;
    }
    .num {
      text-align: right;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      align-items: center;
      gap: 0.5rem;
      margin-top: 0.75rem;
    }
  `,
})
export class GoodsReceiptDetailPage {
  private readonly api = inject(GoodsReceiptsApi);
  private readonly ordersApi = inject(PurchaseOrdersApi);
  private readonly suppliersApi = inject(SuppliersApi);
  private readonly overrides = inject(OverrideService);
  private readonly auth = inject(AuthStore);
  private readonly scope = inject(BranchScope);
  private readonly toast = inject(MessageService);
  private readonly confirm = inject(ConfirmService);
  private readonly i18n = inject(TranslocoService);

  /** Route param `:id`. */
  readonly id = input.required<string>();

  protected readonly receipt = signal<GoodsReceipt | null>(null);
  protected readonly order = signal<PurchaseOrder | null>(null);
  protected readonly supplier = signal<Supplier | null>(null);
  protected readonly lines = signal<LineDraft[]>([]);
  private readonly originalLines = signal<LineDraft[]>([]);
  protected readonly loadError = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly overLines = signal<OverLine[]>([]);
  protected readonly busy = signal(false);
  /** One logical post (its Idempotency-Key), kept while the outcome is unknown and across the override retry. */
  private readonly postAttempt = new SubmitAttempt();
  /** The receipt version the kept post key was issued for: another revision is another operation (a new key). */
  private postVersion: number | null = null;
  /** The page was left: a supervisor authorization that arrives later sends nothing. */
  private destroyed = false;

  protected readonly canEdit = computed(() =>
    this.auth.hasPermission('purchasing.receipts.create'),
  );
  protected readonly canPost = computed(() => this.auth.hasPermission('purchasing.receipts.post'));
  protected readonly editable = computed(
    () => this.receipt()?.status === 'DRAFT' && this.canEdit(),
  );
  protected readonly dirty = computed(() => linesChanged(this.lines(), this.originalLines()));
  protected readonly invalid = computed(() => {
    const r = this.receipt();
    const lines = this.lines();
    return (
      !lines.length ||
      tooManyLines(lines) ||
      Object.keys(lineIssues(lines, !!r?.purchase_order_id)).length > 0
    );
  });
  /** Quantity still pending per order line, from the order (receipts against an order). */
  protected readonly pending = computed<Record<string, string> | null>(() => {
    const o = this.order();
    return o ? Object.fromEntries(o.lines.map((l) => [l.id, l.quantity_pending])) : null;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    this.scope.ensureLoaded();
    effect(() => {
      this.id();
      untracked(() => {
        this.receipt.set(null);
        this.order.set(null);
        this.supplier.set(null);
        this.loadError.set(null);
        this.error.set(null);
        this.overLines.set([]);
        this.postAttempt.reset();
        void this.reload();
      });
    });
  }

  protected branchName(id: string): string | null {
    return this.scope.branches().find((b) => b.id === id)?.name ?? null;
  }

  /** Reads the receipt again (dropping unsaved line edits); `clearOnError` drops it when the read fails. */
  protected async reload(clearOnError = false): Promise<void> {
    const id = this.id();
    try {
      const r = await firstValueFrom(this.api.get(id));
      if (id !== this.id()) return;
      this.show(r);
      this.loadError.set(null);
    } catch (e) {
      if (id !== this.id()) return;
      if (clearOnError || (isApiError(e) && e.status === 404)) this.receipt.set(null);
      this.loadError.set(apiErrorMessage(this.i18n, e));
    }
  }

  /** Shows the server's receipt and takes its lines as the baseline; the order and supplier load alongside. */
  private show(r: GoodsReceipt): void {
    this.receipt.set(r);
    const drafts = receiptLineDrafts(r.lines);
    this.lines.set(drafts);
    this.originalLines.set(drafts);
    if (this.supplier()?.id !== r.supplier_id) {
      firstValueFrom(this.suppliersApi.get(r.supplier_id))
        .then((s) => {
          if (this.receipt()?.supplier_id === s.id) this.supplier.set(s);
        })
        .catch(() => undefined);
    }
    void this.loadOrder(r);
  }

  /** The order's pending quantities change as receipts post, so it is read again with the receipt. */
  private async loadOrder(r: GoodsReceipt): Promise<void> {
    if (!r.purchase_order_id) {
      this.order.set(null);
      return;
    }
    try {
      const o = await firstValueFrom(this.ordersApi.get(r.purchase_order_id));
      if (this.receipt()?.purchase_order_id === o.id) this.order.set(o);
    } catch {
      // Without the order the lines are still editable; only the pending hints are missing.
    }
  }

  protected discard(r: GoodsReceipt): void {
    this.lines.set(receiptLineDrafts(r.lines));
  }

  protected async saveLines(r: GoodsReceipt): Promise<void> {
    if (this.invalid()) return;
    const lines = toReceiptLines(this.lines());
    await this.run(async () => {
      const updated = await firstValueFrom(this.api.replaceLines(r.id, r.version, lines));
      if (updated.id !== this.id()) return;
      this.show(updated);
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('admin.common.saved'),
        life: 3000,
      });
    });
  }

  protected async post(r: GoodsReceipt): Promise<void> {
    if (this.dirty()) return;
    const ok = await this.confirm.ask({
      message: this.i18n.translate('purchasing.receipts.postConfirm', { code: r.code }),
      acceptLabel: this.i18n.translate('purchasing.receipts.post'),
    });
    // Accepted after leaving the receipt, or after it changed: nothing is sent.
    if (
      !ok ||
      this.destroyed ||
      this.receipt()?.id !== r.id ||
      this.receipt()?.version !== r.version
    )
      return;
    if (this.postVersion !== r.version) this.postAttempt.reset();
    this.postVersion = r.version;
    const { key } = this.postAttempt.get();
    await this.run(async () => {
      try {
        const posted = await firstValueFrom(
          this.overrides.run(
            (token) =>
              token && this.destroyed
                ? throwError(() => new Error('The receipt page was left'))
                : this.api.post(r.id, r.version, key, token),
            {
              context: { goods_receipt_id: r.id },
            },
          ),
        );
        this.postAttempt.reset();
        if (posted.id !== this.id()) return;
        this.show(posted);
        this.toast.add({
          severity: 'success',
          summary: this.i18n.translate('purchasing.receipts.posted'),
          life: 3000,
        });
      } catch (e) {
        this.postAttempt.failed(e);
        throw e;
      }
    });
  }

  protected async cancel(r: GoodsReceipt): Promise<void> {
    const ok = await this.confirm.ask({
      message: this.i18n.translate('purchasing.receipts.cancelConfirm', { code: r.code }),
      danger: true,
      acceptLabel: this.i18n.translate('purchasing.receipts.cancel'),
    });
    // Accepted after leaving the receipt, or after it changed: nothing is sent.
    if (
      !ok ||
      this.destroyed ||
      this.receipt()?.id !== r.id ||
      this.receipt()?.version !== r.version
    )
      return;
    await this.run(async () => {
      const updated = await firstValueFrom(this.api.cancel(r.id, r.version));
      if (updated.id !== this.id()) return;
      this.show(updated);
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('purchasing.receipts.cancelled'),
        life: 3000,
      });
    });
  }

  /**
   * Runs an action on the receipt. The error stays on the page (with the lines received above what was pending, if
   * that was the cause). A version conflict, a status conflict or an unknown outcome reloads the receipt, and the
   * actions stay disabled until that read settles.
   */
  private async run(action: () => Promise<void>): Promise<void> {
    if (this.busy()) return;
    const id = this.id();
    this.busy.set(true);
    this.error.set(null);
    this.overLines.set([]);
    try {
      await action();
    } catch (e) {
      if (id !== this.id()) return;
      if (isVersionConflict(e)) {
        this.error.set(this.i18n.translate('admin.common.stale'));
        await this.reload(true);
        return;
      }
      this.error.set(apiErrorMessage(this.i18n, e));
      this.overLines.set(this.describeOver(e));
      if (isTransientError(e) || (isApiError(e) && e.status === 409)) await this.reload(true);
    } finally {
      this.busy.set(false);
    }
  }

  /** The lines of an OVER_RECEIPT_NOT_ALLOWED, by SKU. */
  private describeOver(e: unknown): OverLine[] {
    if (!isApiError(e) || e.code !== 'OVER_RECEIPT_NOT_ALLOWED') return [];
    const over = e.extra<OverReceiptLine[]>('lines') ?? [];
    const lines = this.receipt()?.lines ?? [];
    return over.map((o) => ({
      sku: lines.find((l) => l.po_line_id === o.po_line_id)?.sku ?? o.variant_id,
      received: o.received,
      pending: o.pending,
    }));
  }
}
