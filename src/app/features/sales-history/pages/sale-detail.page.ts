// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { firstValueFrom } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { QtyPipe } from '@shared/pipes/qty.pipe';
import { ReceiptComponent } from '@shared/sales/receipt/receipt.component';
import { ReceiptDocument, Sale, VoidReason } from '@shared/sales/sale.models';
import { grossTotal, lineAmount } from '@shared/sales/sale-totals';
import { SalesApi } from '@shared/sales/sales.api';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { cardLabel } from '@shared/sales/card-label';
import { ReceiptPrinter } from '@shared/sales/receipt/receipt-printer';
import { isZero } from '@shared/util/decimal';
import { ReprintDialogComponent } from '../components/reprint-dialog.component';
import { VoidDialogComponent } from '../components/void-dialog.component';

/** Sale detail: lines, taxes, discounts, payments, customer, void info, receipt, reprint (TIC-03) and void (POS-06). */
@Component({
  selector: 'app-sale-detail-page',
  imports: [
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    DateTzPipe,
    MoneyPipe,
    QtyPipe,
    PageHeaderComponent,
    ReceiptComponent,
    ReprintDialogComponent,
    StatusTagComponent,
    VoidDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (error(); as e) {
      <p-message severity="error" data-testid="sale-error">{{ e }}</p-message>
    }
    @if (sale(); as s) {
      <app-page-header
        [title]="('salesHistory.detail.title' | transloco) + ' ' + (s.ticket_number ?? '')"
      >
        <a routerLink="/sales" class="back">
          <p-button
            type="button"
            icon="pi pi-arrow-left"
            severity="secondary"
            [outlined]="true"
            [label]="'salesHistory.detail.back' | transloco"
          />
        </a>
        <p-button
          type="button"
          icon="pi pi-print"
          severity="secondary"
          [label]="'salesHistory.detail.reprint' | transloco"
          [loading]="reprinting()"
          [disabled]="!canReprint()"
          data-testid="sale-reprint"
          (onClick)="reprint()"
        />
        @if (s.status === 'COMPLETED') {
          <p-button
            type="button"
            icon="pi pi-ban"
            severity="danger"
            [label]="'salesHistory.detail.void' | transloco"
            data-testid="sale-void"
            (onClick)="voidVisible.set(true)"
          />
        }
      </app-page-header>

      @if (justVoided()) {
        <p-message severity="success" data-testid="sale-voided-msg">{{
          'salesHistory.detail.voidedOk' | transloco
        }}</p-message>
      }

      <div class="layout">
        <div class="main">
          <section class="panel summary" data-testid="sale-summary">
            <dl>
              <div>
                <dt>{{ 'salesHistory.cols.status' | transloco }}</dt>
                <dd>
                  <app-status-tag
                    [status]="s.status"
                    [label]="'salesHistory.status.' + s.status | transloco"
                  />
                </dd>
              </div>
              <div>
                <dt>{{ 'salesHistory.cols.date' | transloco }}</dt>
                <dd>{{ s.completed_at ?? s.created_at | dateTz }}</dd>
              </div>
              <div>
                <dt>{{ 'salesHistory.detail.customer' | transloco }}</dt>
                <dd>
                  @if (s.customer && !s.customer.is_system && canOpenCustomer()) {
                    <a [routerLink]="['/customers', s.customer.id]">{{
                      s.customer.display_name
                    }}</a>
                  } @else {
                    {{ s.customer?.display_name ?? '—' }}
                  }
                  @if (s.customer?.document_number) {
                    <small class="field-hint">
                      {{ s.customer?.document_type }} {{ s.customer?.document_number }}
                    </small>
                  }
                </dd>
              </div>
              <div>
                <dt>{{ 'salesHistory.cols.reprints' | transloco }}</dt>
                <dd data-testid="sale-reprint-count">{{ s.reprint_count }}</dd>
              </div>
              @if (s.note) {
                <div>
                  <dt>{{ 'salesHistory.detail.note' | transloco }}</dt>
                  <dd>{{ s.note }}</dd>
                </div>
              }
            </dl>
          </section>

          @if (s.layaway_expires_at) {
            <section class="panel" data-testid="sale-layaway-info">
              <h2>{{ 'salesHistory.detail.layawayInfo' | transloco }}</h2>
              <dl>
                <div>
                  <dt>{{ 'pos.layaway.paid' | transloco }}</dt>
                  <dd data-testid="sale-layaway-paid">{{ s.paid_total | money }}</dd>
                </div>
                @if (s.status === 'PARTIALLY_PAID') {
                  <div>
                    <dt>{{ 'pos.layaway.balance' | transloco }}</dt>
                    <dd data-testid="sale-layaway-balance">
                      <strong>{{ s.layaway_balance | money }}</strong>
                    </dd>
                  </div>
                }
                <div>
                  <dt>{{ 'pos.layaways.expires' | transloco }}</dt>
                  <dd>{{ s.layaway_expires_at | dateTz: 'date' }}</dd>
                </div>
                @if (s.cancelled_at) {
                  <div>
                    <dt>{{ 'salesHistory.detail.cancelledAt' | transloco }}</dt>
                    <dd>{{ s.cancelled_at | dateTz }}</dd>
                  </div>
                  <div>
                    <dt>{{ 'pos.layawayCancel.reason' | transloco }}</dt>
                    <dd data-testid="sale-cancel-reason">{{ s.cancel_reason }}</dd>
                  </div>
                }
              </dl>
            </section>
          }

          @if (s.voided_at) {
            <section class="panel void-info" data-testid="sale-void-info">
              <h2>{{ 'salesHistory.detail.voidInfo' | transloco }}</h2>
              <dl>
                <div>
                  <dt>{{ 'salesHistory.detail.voidedAt' | transloco }}</dt>
                  <dd>{{ s.voided_at | dateTz }}</dd>
                </div>
                <div>
                  <dt>{{ 'salesHistory.void.reason' | transloco }}</dt>
                  <dd>{{ reasonName(s.void_reason) }}</dd>
                </div>
                @if (s.void_note) {
                  <div>
                    <dt>{{ 'salesHistory.void.note' | transloco }}</dt>
                    <dd>{{ s.void_note }}</dd>
                  </div>
                }
              </dl>
            </section>
          }

          <section class="panel">
            <h2>{{ 'salesHistory.detail.lines' | transloco }}</h2>
            <div class="scroll">
              <table class="lines" data-testid="sale-lines">
                <thead>
                  <tr>
                    <th>{{ 'salesHistory.detail.product' | transloco }}</th>
                    <th class="num">{{ 'salesHistory.detail.qty' | transloco }}</th>
                    <th class="num">{{ 'salesHistory.detail.unitPrice' | transloco }}</th>
                    <th class="num">{{ 'salesHistory.detail.discount' | transloco }}</th>
                    <th class="num">{{ 'salesHistory.cols.total' | transloco }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (l of s.lines; track l.id) {
                    <tr [attr.data-testid]="'sale-line-' + l.sku" [class.modifier]="l.is_modifier">
                      <td>
                        @if (l.is_modifier) {
                          + {{ l.name }}
                        } @else {
                          {{ l.name }}<br /><small class="field-hint">{{ l.sku }}</small>
                        }
                        @for (t of l.taxes; track t.tax_rate_id) {
                          <small class="field-hint tax">
                            {{ t.name }} {{ t.amount | money }}
                          </small>
                        }
                      </td>
                      <td class="num">{{ l.quantity | qty }}</td>
                      <td class="num">{{ l.unit_price | money }}</td>
                      <td class="num">
                        {{ l.discount ? (l.discount.amount | money) : '—' }}
                      </td>
                      <td class="num">{{ lineAmount(l) | money }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>

          <section class="panel totals" data-testid="sale-totals">
            <dl>
              <div>
                <dt>{{ 'receipt.subtotal' | transloco }}</dt>
                <dd data-testid="sale-subtotal">
                  {{ grossTotal(s, s.prices_include_tax) | money }}
                </dd>
              </div>
              @if (!isZero(s.discount_total)) {
                <div>
                  <dt>
                    {{ 'receipt.discount' | transloco }}
                    @if (s.document_discount?.reason_code; as rc) {
                      <small class="field-hint">({{ rc }})</small>
                    }
                  </dt>
                  <dd>-{{ s.discount_total | money }}</dd>
                </div>
              }
              @if (!s.prices_include_tax) {
                @for (t of s.tax_breakdown; track t.name + t.rate) {
                  <div>
                    <dt>{{ t.name }}</dt>
                    <dd>{{ t.tax_amount | money }}</dd>
                  </div>
                }
              }
              <div class="grand">
                <dt>{{ 'receipt.total' | transloco }}</dt>
                <dd data-testid="sale-total">{{ s.total | money }}</dd>
              </div>
              @if (s.prices_include_tax) {
                @for (t of s.tax_breakdown; track t.name + t.rate) {
                  <div>
                    <dt>{{ 'pos.totals.includes' | transloco: { tax: t.name } }}</dt>
                    <dd>{{ t.tax_amount | money }}</dd>
                  </div>
                }
              }
              @if (!isZero(s.rounding_adjustment)) {
                <div>
                  <dt>{{ 'receipt.rounding' | transloco }}</dt>
                  <dd>{{ s.rounding_adjustment | money }}</dd>
                </div>
              }
            </dl>
          </section>

          <section class="panel">
            <h2>{{ 'salesHistory.detail.payments' | transloco }}</h2>
            <ul class="payments" data-testid="sale-payments">
              @for (p of s.payments; track p.id) {
                <li>
                  <span>
                    {{ p.method }}
                    @if (p.reference) {
                      <small class="field-hint"
                        >{{ 'receipt.reference' | transloco }} {{ p.reference }}</small
                      >
                    }
                    @if (card(p); as c) {
                      <small class="field-hint" data-testid="sale-payment-card">{{ c }}</small>
                    }
                    @if (p.status === 'REFUNDED') {
                      <small class="field-hint"
                        >({{ 'salesHistory.detail.refunded' | transloco }})</small
                      >
                    }
                  </span>
                  <strong>{{ p.amount | money }}</strong>
                </li>
              }
            </ul>
          </section>
        </div>

        <aside class="panel preview" data-testid="sale-receipt-preview">
          <h2>{{ 'salesHistory.detail.receipt' | transloco }}</h2>
          @if (receipt(); as r) {
            <div class="paper"><app-receipt [receipt]="r" /></div>
          } @else {
            <p class="field-hint">{{ 'common.loading' | transloco }}</p>
          }
        </aside>
      </div>

      <app-void-dialog [(visible)]="voidVisible" [sale]="s" (voided)="onVoided($event)" />
      <app-reprint-dialog [(visible)]="reprintVisible" [receipt]="copy()" />
    } @else if (!error()) {
      <p>{{ 'common.loading' | transloco }}</p>
    }
  `,
  styles: `
    .layout {
      display: grid;
      gap: 1rem;
      grid-template-columns: 1fr;
      @media (min-width: 992px) {
        grid-template-columns: minmax(0, 1fr) 24rem;
        align-items: start;
      }
    }
    .main {
      display: flex;
      flex-direction: column;
      gap: 1rem;
      min-width: 0;
    }
    h2 {
      margin: 0 0 0.75rem;
      font-size: 1.05rem;
    }
    dl {
      margin: 0;
      display: grid;
      gap: 0.5rem 1.5rem;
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
    }
    .totals dl {
      grid-template-columns: 1fr;
    }
    .totals dl > div {
      flex-direction: row;
      justify-content: space-between;
    }
    .grand {
      font-weight: 700;
      font-size: 1.15rem;
      border-top: 1px solid var(--p-content-border-color);
      padding-top: 0.5rem;
    }
    .scroll {
      overflow-x: auto;
    }
    .lines tr.modifier td {
      font-size: 0.9em;
      color: var(--p-text-muted-color);
    }
    .lines tr.modifier td:first-child {
      padding-left: 1.5rem;
    }
    .lines {
      width: 100%;
      border-collapse: collapse;
    }
    .lines th,
    .lines td {
      padding: 0.4rem 0.5rem;
      border-bottom: 1px solid var(--p-content-border-color);
      text-align: left;
      vertical-align: top;
    }
    .num {
      text-align: right !important;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .tax {
      display: block;
    }
    .payments {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }
    .payments li {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
    }
    .paper {
      background: #fff;
      border: 1px solid var(--p-content-border-color);
      overflow-x: auto;
    }
    .void-info {
      border-color: var(--p-red-400);
    }
    .back {
      text-decoration: none;
    }
  `,
})
export class SaleDetailPage implements OnInit {
  protected readonly card = cardLabel;
  private readonly api = inject(SalesApi);
  private readonly auth = inject(AuthStore);
  private readonly i18n = inject(TranslocoService);
  private readonly toast = inject(MessageService);
  private readonly printer = inject(ReceiptPrinter);

  /** Route param `:id` (component input binding). */
  readonly id = input.required<string>();

  protected readonly sale = signal<Sale | null>(null);
  protected readonly receipt = signal<ReceiptDocument | null>(null);
  protected readonly copy = signal<ReceiptDocument | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly reasons = signal<VoidReason[]>([]);
  protected readonly voidVisible = signal(false);
  protected readonly reprintVisible = signal(false);
  protected readonly reprinting = signal(false);
  protected readonly justVoided = signal(false);
  protected readonly grossTotal = grossTotal;
  protected readonly lineAmount = lineAmount;
  protected readonly isZero = isZero;

  protected readonly canOpenCustomer = computed(() => this.auth.hasPermission('customers.read'));
  /** The ticket exists for COMPLETED and VOIDED sales only. */
  protected readonly canReprint = computed(() => {
    const s = this.sale()?.status;
    return s === 'COMPLETED' || s === 'VOIDED' || s === 'VOID_PENDING_FISCAL';
  });

  ngOnInit(): void {
    void this.load();
    firstValueFrom(this.api.voidReasons())
      .then((r) => this.reasons.set(r))
      .catch(() => undefined);
  }

  private async load(): Promise<void> {
    this.error.set(null);
    try {
      const s = await firstValueFrom(this.api.get(this.id()));
      this.sale.set(s);
      await this.loadReceipt(s);
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    }
  }

  /** The receipt exists once there is a ticket number, and for a layaway in progress (its deposit receipt). */
  private async loadReceipt(s: Sale): Promise<void> {
    this.receipt.set(null);
    if (!s.ticket_number && s.status !== 'PARTIALLY_PAID') return;
    try {
      this.receipt.set(await firstValueFrom(this.api.receipt(s.id)));
    } catch {
      this.receipt.set(null);
    }
  }

  protected reasonName(code: string | null): string {
    return this.reasons().find((r) => r.code === code)?.name ?? code ?? '—';
  }

  protected async reprint(): Promise<void> {
    const s = this.sale();
    if (!s || this.reprinting()) return;
    this.reprinting.set(true);
    try {
      if (this.printer.isDirect()) {
        // Straight to the thermal printer of this computer: the server renders (and counts) the copy as ESC/POS.
        const outcome = await this.printer.printCopyDirect(s.id);
        this.toast.add(
          outcome.ok
            ? {
                severity: 'success',
                summary: this.i18n.translate('salesHistory.reprint.sent'),
                life: 3000,
              }
            : {
                severity: 'error',
                summary: this.i18n.translate('salesHistory.reprint.failed'),
                detail: outcome.detail ?? undefined,
                life: 6000,
              },
        );
      } else {
        this.copy.set(await firstValueFrom(this.api.reprint(s.id)));
        this.reprintVisible.set(true);
      }
      // The reprint counter changed on the server.
      this.sale.set(await firstValueFrom(this.api.get(s.id)));
    } catch (e) {
      this.toast.add({
        severity: 'error',
        summary: this.i18n.translate('salesHistory.reprint.failed'),
        detail: apiErrorMessage(this.i18n, e),
        life: 6000,
      });
    } finally {
      this.reprinting.set(false);
    }
  }

  protected onVoided(s: Sale): void {
    this.sale.set(s);
    this.justVoided.set(true);
    void this.loadReceipt(s);
  }
}
