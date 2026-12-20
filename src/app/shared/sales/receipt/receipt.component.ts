// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  ViewEncapsulation,
  computed,
  inject,
  input,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { UomPipe } from '@shared/pipes/uom.pipe';
import { formatMoney } from '@shared/pipes/money.pipe';
import { parseDecimal } from '@shared/util/decimal';
import { cardLabel } from '../card-label';
import { ReceiptDocument, ReceiptLine, ReceiptTax } from '../sale.models';
import { grossTotal, receiptIncludesTax, receiptLineGross, taxLabel } from '../sale-totals';

/**
 * Receipt (TIC-01) rendered from the neutral JSON `GET /sales/{id}/receipt?format=json`. Always black on white
 * (it is paper), 80 mm or 58 mm wide (template `paper_width`). Printed through `ReceiptPrinter`.
 */
@Component({
  selector: 'app-receipt',
  imports: [UomPipe, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  template: `
    @let r = receipt();
    <article
      class="rcpt"
      [class.rcpt--58]="paperWidth() === 58"
      [attr.data-testid]="'receipt'"
      [attr.aria-label]="'receipt.title' | transloco"
    >
      @if (r.is_voided) {
        <p class="rcpt__banner" data-testid="receipt-voided">
          {{ r.void_legend ?? ('receipt.voided' | transloco) }}
        </p>
      }
      @if (r.is_copy) {
        <p class="rcpt__banner" data-testid="receipt-copy">
          {{ 'receipt.copy' | transloco }}{{ r.reprint_number ? ' #' + r.reprint_number : '' }}
        </p>
      }
      <header class="rcpt__center">
        <strong>{{ r.business.trade_name ?? r.business.legal_name }}</strong>
        @if (r.business.trade_name) {
          <div>{{ r.business.legal_name }}</div>
        }
        <div>NIT {{ r.business.tax_id }}</div>
        @if (r.business.address) {
          <div>{{ r.business.address }}{{ r.business.city ? ', ' + r.business.city : '' }}</div>
        }
        @if (r.branch_name) {
          <div>{{ r.branch_name }}</div>
        }
      </header>
      <hr />
      @if (r.layaway) {
        <p class="rcpt__banner" data-testid="receipt-layaway">
          {{ 'receipt.layaway' | transloco }}
        </p>
      }
      @if (r.ticket_number) {
        <div class="rcpt__row">
          <span>{{ 'receipt.ticket' | transloco }}</span>
          <strong data-testid="receipt-ticket">{{ r.ticket_number }}</strong>
        </div>
      }
      <div class="rcpt__row">
        <span>{{ 'receipt.date' | transloco }}</span>
        <span>{{ issued() }}</span>
      </div>
      @if (r.cashier_name) {
        <div class="rcpt__row">
          <span>{{ 'receipt.cashier' | transloco }}</span>
          <span>{{ r.cashier_name }}</span>
        </div>
      }
      @if (r.customer) {
        <div class="rcpt__row">
          <span>{{ 'receipt.customer' | transloco }}</span>
          <span>{{ r.customer.name }}</span>
        </div>
        @if (r.customer.document_number) {
          <div class="rcpt__row">
            <span>{{ r.customer.document_type ?? 'ID' }}</span>
            <span>{{ r.customer.document_number }}</span>
          </div>
        }
      }
      <hr />
      @for (l of r.lines; track $index) {
        @if (l.is_modifier) {
          <div class="rcpt__row rcpt__muted rcpt__mod">
            <span>+ {{ l.name }}</span>
            @if (isPositive(lineGross(l))) {
              <span>{{ money(lineGross(l)) }}</span>
            }
          </div>
          @if (isPositive(l.discount_amount)) {
            <div class="rcpt__row rcpt__muted rcpt__mod">
              <span>{{ 'receipt.discount' | transloco }}</span>
              <span>-{{ money(l.discount_amount) }}</span>
            </div>
          }
        } @else {
          <div class="rcpt__line">
            <div>{{ l.name }}</div>
            <div class="rcpt__row rcpt__muted">
              <span>{{ qty(l.quantity) }} {{ l.uom | uom }} x {{ money(l.unit_price) }}</span>
              <span>{{ money(lineGross(l)) }}</span>
            </div>
            @if (isPositive(l.discount_amount)) {
              <div class="rcpt__row rcpt__muted">
                <span>{{ 'receipt.discount' | transloco }}</span>
                <span>-{{ money(l.discount_amount) }}</span>
              </div>
            }
            @if (l.note) {
              <div class="rcpt__muted">{{ l.note }}</div>
            }
          </div>
        }
      }
      <hr />
      <div class="rcpt__row">
        <span>{{ 'receipt.subtotal' | transloco }}</span>
        <span data-testid="receipt-subtotal">{{ money(gross()) }}</span>
      </div>
      @if (isPositive(r.discount_total)) {
        <div class="rcpt__row">
          <span>{{ 'receipt.discount' | transloco }}</span>
          <span>-{{ money(r.discount_total) }}</span>
        </div>
      }
      @if (!includesTax()) {
        @for (t of r.taxes; track $index) {
          <div class="rcpt__row rcpt__muted">
            <span>{{ taxName(t) }}</span>
            <span>{{ money(t.tax_amount) }}</span>
          </div>
        }
      }
      <div class="rcpt__row rcpt__total">
        <span>{{ 'receipt.total' | transloco }}</span>
        <strong data-testid="receipt-total">{{ money(r.total) }}</strong>
      </div>
      @if (includesTax()) {
        @for (t of r.taxes; track $index) {
          <div class="rcpt__row rcpt__muted" data-testid="receipt-included-tax">
            <span>{{
              'receipt.includes' | transloco: { tax: taxName(t), base: money(t.taxable_base) }
            }}</span>
            <span>{{ money(t.tax_amount) }}</span>
          </div>
        }
      }
      @if (!isZero(r.rounding_adjustment)) {
        <div class="rcpt__row" data-testid="receipt-rounding">
          <span>{{ 'receipt.rounding' | transloco }}</span>
          <span>{{ money(r.rounding_adjustment) }}</span>
        </div>
      }
      <hr />
      @for (p of r.payments; track $index) {
        <div class="rcpt__row">
          <span>{{ p.method }}</span>
          <span>{{ money(p.tendered_amount ?? p.amount) }}</span>
        </div>
        @if (p.reference) {
          <div class="rcpt__muted">{{ 'receipt.reference' | transloco }}: {{ p.reference }}</div>
        }
        @if (card(p); as c) {
          <div class="rcpt__muted" data-testid="receipt-card">
            {{ 'receipt.card' | transloco }}: {{ c }}
          </div>
        }
      }
      @if (!isZero(r.change_total)) {
        <div class="rcpt__row rcpt__total">
          <span>{{ 'receipt.change' | transloco }}</span>
          <strong data-testid="receipt-change">{{ money(r.change_total) }}</strong>
        </div>
      }
      @if (r.layaway; as l) {
        <hr />
        <div class="rcpt__row">
          <span>{{ 'receipt.layawayPaid' | transloco }}</span>
          <span>{{ money(l.paid) }}</span>
        </div>
        <div class="rcpt__row rcpt__total">
          <span>{{ 'receipt.layawayBalance' | transloco }}</span>
          <strong data-testid="receipt-layaway-balance">{{ money(l.balance) }}</strong>
        </div>
        <div class="rcpt__row">
          <span>{{ 'receipt.layawayExpires' | transloco }}</span>
          <span>{{ day(l.expires_at) }}</span>
        </div>
      }
      <p class="rcpt__center rcpt__muted">{{ 'receipt.thanks' | transloco }}</p>
    </article>
  `,
  styles: `
    .rcpt {
      width: 80mm;
      max-width: 100%;
      margin: 0 auto;
      padding: 4mm;
      box-sizing: border-box;
      background: #fff;
      color: #000;
      font:
        12px/1.35 'Courier New',
        ui-monospace,
        monospace;
    }
    .rcpt--58 {
      width: 58mm;
      font-size: 11px;
    }
    .rcpt hr {
      border: 0;
      border-top: 1px dashed #000;
      margin: 6px 0;
    }
    .rcpt__center {
      text-align: center;
    }
    .rcpt__row {
      display: flex;
      justify-content: space-between;
      gap: 8px;
    }
    .rcpt__muted {
      color: #333;
    }
    .rcpt__mod {
      padding-left: 1ch;
    }
    .rcpt__total {
      font-size: 1.15em;
    }
    .rcpt__banner {
      margin: 0 0 6px;
      padding: 2px;
      border: 2px solid #000;
      text-align: center;
      font-weight: 700;
      letter-spacing: 0.1em;
    }
    .rcpt__line {
      margin-bottom: 4px;
    }
  `,
})
export class ReceiptComponent {
  readonly receipt = input.required<ReceiptDocument>();
  readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly paperWidth = computed(() => this.receipt().template?.paper_width ?? 80);

  protected readonly issued = computed(() => {
    const r = this.receipt();
    try {
      return new Intl.DateTimeFormat(r.locale, {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: r.time_zone,
      }).format(new Date(r.issued_at));
    } catch {
      return r.issued_at;
    }
  });

  protected readonly card = cardLabel;
  protected readonly includesTax = computed(() => receiptIncludesTax(this.receipt()));
  /** Subtotal before discounts: with the discount (and the taxes not in the prices) it gives the total. */
  protected readonly gross = computed(() => grossTotal(this.receipt(), this.includesTax()));

  protected lineGross(l: ReceiptLine): string {
    return receiptLineGross(l, this.includesTax());
  }

  protected taxName(t: ReceiptTax): string {
    return taxLabel(t.name, t.rate, t.is_fixed);
  }

  /** A date of the receipt (the layaway expiry) in the business timezone. */
  protected day(iso: string): string {
    const r = this.receipt();
    try {
      return new Intl.DateTimeFormat(r.locale, {
        dateStyle: 'short',
        timeZone: r.time_zone,
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  }

  protected money(v: string | null): string {
    const r = this.receipt();
    return formatMoney(v, r.currency, r.minor_units, r.locale);
  }

  protected qty(v: string): string {
    const b = parseDecimal(v);
    return b
      ? new Intl.NumberFormat(this.receipt().locale, { maximumFractionDigits: 3 }).format(Number(b))
      : v;
  }

  protected isPositive(v: string): boolean {
    return parseDecimal(v)?.gt(0) ?? false;
  }

  protected isZero(v: string): boolean {
    return parseDecimal(v)?.eq(0) ?? true;
  }
}
