// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, OnInit, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { firstValueFrom } from 'rxjs';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { saveResponse } from '@shared/util/download';
import { CashApi } from '../data/cash.api';
import { differenceKind } from '../data/cash-math';
import { ZReport } from '../data/models';

/** CAJ-02 RN-7: Z report of a CLOSED session, JSON on screen and PDF download. */
@Component({
  selector: 'app-z-report-page',
  imports: [
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    TableModule,
    DateTzPipe,
    MoneyPipe,
    PageHeaderComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'cash.z.title' | transloco"
      [subtitle]="
        report() ? ('cash.session.number' | transloco: { n: report()!.session.number }) : ''
      "
    >
      <p-button
        routerLink="/cash"
        severity="secondary"
        [outlined]="true"
        icon="pi pi-arrow-left"
        [label]="'cash.z.back' | transloco"
      />
      <p-button
        icon="pi pi-file-pdf"
        [label]="'cash.z.pdf' | transloco"
        [loading]="pdfBusy()"
        [disabled]="!report()"
        data-testid="z-pdf"
        (onClick)="downloadPdf()"
      />
    </app-page-header>

    @if (error()) {
      <p-message severity="error" data-testid="z-error">{{ error() }}</p-message>
    }

    @if (report(); as r) {
      <div data-testid="z-report">
        <section class="panel block">
          <h2>{{ r.business.trade_name ?? r.business.legal_name }}</h2>
          <p class="muted">
            {{ r.business.legal_name }} · {{ r.business.tax_id }}
            @if (r.business.address) {
              · {{ r.business.address }}
            }
            @if (r.business.city) {
              , {{ r.business.city }}
            }
          </p>
          <dl class="kv">
            <div>
              <dt>{{ 'cash.z.register' | transloco }}</dt>
              <dd>{{ r.session.register_name }} ({{ r.session.branch_name }})</dd>
            </div>
            <div>
              <dt>{{ 'cash.z.opened' | transloco }}</dt>
              <dd>{{ r.session.opened_at | dateTz }} · {{ r.session.opened_by_name }}</dd>
            </div>
            <div>
              <dt>{{ 'cash.z.closed' | transloco }}</dt>
              <dd>{{ r.session.closed_at | dateTz }} · {{ r.session.closed_by_name }}</dd>
            </div>
            @if (r.session.approved_by_name) {
              <div>
                <dt>{{ 'cash.z.approvedBy' | transloco }}</dt>
                <dd>{{ r.session.approved_by_name }}</dd>
              </div>
            }
          </dl>
          @if (r.session.closing_note) {
            <p>{{ 'cash.closing.note' | transloco }}: {{ r.session.closing_note }}</p>
          }
        </section>

        <section class="panel block">
          <h3>{{ 'cash.z.cash' | transloco }}</h3>
          <dl class="kv">
            <div>
              <dt>{{ 'cash.summary.openingFloat' | transloco }}</dt>
              <dd>{{ r.cash.opening_float | money }}</dd>
            </div>
            <div>
              <dt>{{ 'cash.summary.cashSales' | transloco }}</dt>
              <dd>{{ r.cash.cash_sales | money }}</dd>
            </div>
            <div>
              <dt>{{ 'cash.summary.refunds' | transloco }}</dt>
              <dd>{{ r.cash.cash_refunds | money }}</dd>
            </div>
            <div>
              <dt>{{ 'cash.summary.movementsIn' | transloco }}</dt>
              <dd>{{ r.cash.movements_in | money }}</dd>
            </div>
            <div>
              <dt>{{ 'cash.summary.movementsOut' | transloco }}</dt>
              <dd>{{ r.cash.movements_out | money }}</dd>
            </div>
            <div>
              <dt>{{ 'cash.summary.expected' | transloco }}</dt>
              <dd data-testid="z-expected">{{ r.cash.expected_cash | money }}</dd>
            </div>
            <div>
              <dt>{{ 'cash.closing.counted' | transloco }}</dt>
              <dd data-testid="z-counted">{{ r.cash.counted_cash | money }}</dd>
            </div>
            <div>
              <dt>{{ 'cash.closing.difference' | transloco }}</dt>
              <dd
                [class.neg]="kind(r) === 'shortage'"
                [class.pos]="kind(r) === 'surplus'"
                data-testid="z-difference"
              >
                {{ r.cash.cash_difference | money }}
              </dd>
            </div>
            <div>
              <dt>{{ 'cash.z.vaultDrop' | transloco }}</dt>
              <dd>{{ r.cash.vault_drop | money }}</dd>
            </div>
            <div>
              <dt>{{ 'cash.closing.floatLeft' | transloco }}</dt>
              <dd>{{ r.cash.float_left | money }}</dd>
            </div>
          </dl>
        </section>

        <section class="panel block">
          <h3>{{ 'cash.z.methods' | transloco }}</h3>
          <p-table [value]="r.methods" styleClass="stack-table">
            <ng-template #header>
              <tr>
                <th>{{ 'cash.z.method' | transloco }}</th>
                <th class="num">{{ 'cash.summary.expected' | transloco }}</th>
                <th class="num">{{ 'cash.closing.counted' | transloco }}</th>
                <th class="num">{{ 'cash.closing.difference' | transloco }}</th>
              </tr>
            </ng-template>
            <ng-template #body let-m>
              <tr>
                <td [attr.data-label]="'cash.z.method' | transloco">{{ m.name }}</td>
                <td class="num" [attr.data-label]="'cash.summary.expected' | transloco">
                  {{ m.expected_amount ?? '' | money }}
                </td>
                <td class="num" [attr.data-label]="'cash.closing.counted' | transloco">
                  {{ m.counted_amount ?? '' | money }}
                </td>
                <td class="num" [attr.data-label]="'cash.closing.difference' | transloco">
                  {{ m.difference ?? '' | money }}
                </td>
              </tr>
            </ng-template>
          </p-table>
        </section>

        <section class="panel block">
          <h3>{{ 'cash.z.sales' | transloco }}</h3>
          <dl class="kv">
            <div>
              <dt>{{ 'cash.z.salesCount' | transloco }}</dt>
              <dd>{{ r.sales.sales_count }}</dd>
            </div>
            <div>
              <dt>{{ 'cash.z.gross' | transloco }}</dt>
              <dd>{{ r.sales.gross_total | money }}</dd>
            </div>
            <div>
              <dt>{{ 'cash.z.discounts' | transloco }}</dt>
              <dd>{{ r.sales.discounts_total | money }}</dd>
            </div>
            <div>
              <dt>{{ 'cash.z.voids' | transloco }}</dt>
              <dd>{{ r.sales.voids_count }} · {{ r.sales.voids_amount | money }}</dd>
            </div>
            @if (r.sales.first_ticket_number) {
              <div>
                <dt>{{ 'cash.z.tickets' | transloco }}</dt>
                <dd>{{ r.sales.first_ticket_number }} – {{ r.sales.last_ticket_number }}</dd>
              </div>
            }
          </dl>
          @if (r.sales.taxes.length) {
            <ul class="lines">
              @for (t of r.sales.taxes; track t.name + t.rate) {
                <li>
                  <span>{{ t.name }}</span>
                  <span>{{ t.taxable_base | money }} → {{ t.tax_amount | money }}</span>
                </li>
              }
            </ul>
          }
          @if (r.sales.sold_by_cashier.length) {
            <h4>{{ 'cash.z.byCashier' | transloco }}</h4>
            <ul class="lines">
              @for (c of r.sales.sold_by_cashier; track c.cashier_id) {
                <li>
                  <span>{{ c.name }} ({{ c.sales_count }})</span>
                  <span>{{ c.amount | money }}</span>
                </li>
              }
            </ul>
          }
        </section>

        <section class="panel block">
          <h3>{{ 'cash.movements.title' | transloco }}</h3>
          @if (r.movements.length) {
            <ul class="lines">
              @for (m of r.movements; track m.id) {
                <li [class.reversed]="m.reversed">
                  <span
                    >#{{ m.number }} {{ 'cash.movements.' + m.type | transloco }} ·
                    {{ reasonLabel(m.reason_code) }}</span
                  >
                  <span>{{ m.type === 'OUT' ? '-' : '+' }}{{ m.amount | money }}</span>
                </li>
              }
            </ul>
          } @else {
            <p class="muted">{{ 'cash.movements.empty' | transloco }}</p>
          }
        </section>
      </div>
    }
  `,
  styles: `
    .block {
      margin-bottom: 1rem;
    }
    h2,
    h3,
    h4 {
      margin: 0 0 0.5rem;
    }
    h3 {
      font-size: 1.05rem;
    }
    .muted {
      color: var(--p-text-muted-color);
    }
    .kv {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
      gap: 0.75rem 1rem;
      margin: 0;
    }
    dt {
      color: var(--p-text-muted-color);
      font-size: 0.85rem;
    }
    dd {
      margin: 0.1rem 0 0;
      font-variant-numeric: tabular-nums;
    }
    .neg {
      color: var(--app-danger-text);
    }
    .pos {
      color: var(--app-warn-text);
    }
    .num {
      text-align: right;
    }
    .lines {
      list-style: none;
      margin: 0.5rem 0 0;
      padding: 0;
    }
    .lines li {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
      padding: 0.3rem 0;
      border-bottom: 1px solid var(--p-content-border-color);
    }
    .lines .reversed {
      text-decoration: line-through;
      color: var(--p-text-muted-color);
    }
  `,
})
export class ZReportPage implements OnInit {
  private readonly api = inject(CashApi);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  /** Route param. */
  readonly id = input.required<string>();

  protected readonly report = signal<ZReport | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly pdfBusy = signal(false);

  ngOnInit(): void {
    firstValueFrom(this.api.zReport(this.id()))
      .then((r) => this.report.set(r))
      .catch((e) => this.error.set(apiErrorMessage(this.i18n, e)));
  }

  protected kind(r: ZReport) {
    return differenceKind(r.cash.cash_difference);
  }

  protected reasonLabel(code: string): string {
    const key = `cash.reasons.${code}`;
    const t = this.i18n.translate(key);
    return t === key ? code : t;
  }

  protected async downloadPdf(): Promise<void> {
    if (this.pdfBusy()) return;
    this.pdfBusy.set(true);
    try {
      const resp = await firstValueFrom(this.api.zReportPdf(this.id()));
      saveResponse(resp, `z-report-${this.report()?.session.number ?? this.id()}.pdf`);
    } catch (e) {
      this.toast.add({ severity: 'error', summary: apiErrorMessage(this.i18n, e), life: 6000 });
    } finally {
      this.pdfBusy.set(false);
    }
  }
}
