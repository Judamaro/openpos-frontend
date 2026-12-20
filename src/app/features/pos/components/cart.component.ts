// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  output,
  untracked,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { QtyPipe } from '@shared/pipes/qty.pipe';
import { groupModifierLines } from '@shared/sales/modifier-lines';
import { SaleLine, TaxBreakdownEntry } from '@shared/sales/sale.models';
import { grossTotal, lineAmount, taxLabel } from '@shared/sales/sale-totals';
import { fromBig, isZero, toBig } from '@shared/util/decimal';
import { PosStore } from '../state/pos.store';

/** Quantity after pressing + / -, in whole units; null for a WEIGHT product, whose measured weight is only typed. */
export function stepQuantity(
  line: Pick<SaleLine, 'quantity' | 'sell_by'>,
  dir: 1 | -1,
): string | null {
  return line.sell_by === 'UNIT' ? fromBig(toBig(line.quantity).plus(dir), 3) : null;
}

/** The cart: lines with quantity controls, discounts, the server's totals and tax breakdown. */
@Component({
  selector: 'app-cart',
  imports: [TranslocoPipe, ButtonModule, TagModule, MoneyPipe, QtyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cart" data-testid="cart">
      <button type="button" class="customer" data-testid="cart-customer" (click)="customer.emit()">
        <i class="pi pi-user" aria-hidden="true"></i>
        <span class="customer__name">{{
          store.customerName() ?? ('pos.customer.final' | transloco)
        }}</span>
        <span class="customer__change">{{ 'pos.customer.change' | transloco }}</span>
        <kbd>F4</kbd>
      </button>

      @if (store.lines().length === 0) {
        <p class="empty" data-testid="cart-empty">{{ 'pos.cart.empty' | transloco }}</p>
      } @else {
        <ul class="lines" data-testid="cart-lines">
          @for (l of parents(); track l.id) {
            <li
              class="line"
              [class.selected]="l.id === store.selectedLineId()"
              [attr.data-testid]="'cart-line-' + l.sku"
              [attr.data-line]="l.id"
            >
              <div class="line__main">
                <button
                  type="button"
                  class="line__name"
                  [attr.aria-pressed]="l.id === store.selectedLineId()"
                  (click)="select(l.id)"
                >
                  {{ l.name }}
                </button>
                <strong class="line__total" data-testid="line-total">{{
                  amountOf(l) | money
                }}</strong>
              </div>
              <div class="line__sub">
                <span class="muted">
                  @if (l.id !== store.selectedLineId()) {
                    <span class="line__qty" data-testid="line-qty">{{ l.quantity | qty }}</span>
                    {{ l.sell_by === 'WEIGHT' ? l.uom + ' ×' : '×' }}
                  }
                  {{ l.unit_price | money }}{{ l.sell_by === 'WEIGHT' ? ' / ' + l.uom : '' }}
                  @if (l.unit_price_overridden) {
                    <p-tag severity="warn" [value]="'pos.cart.manualPrice' | transloco" />
                  }
                </span>
                @if (l.discount; as d) {
                  <p-tag
                    severity="success"
                    [value]="
                      '-' +
                      (d.amount | money) +
                      (d.type === 'PERCENT' ? ' (' + (d.value | qty: 2) + '%)' : '')
                    "
                  />
                }
                @if (shortage(l); as s) {
                  <p-tag
                    severity="danger"
                    [value]="
                      s === 'none'
                        ? ('pos.stock.none' | transloco)
                        : ('pos.stock.only' | transloco: { available: (s | qty) })
                    "
                    data-testid="line-stock"
                  />
                }
              </div>
              @if (l.note) {
                <p class="note" data-testid="line-note">
                  {{ 'pos.cart.noteShown' | transloco: { note: l.note } }}
                </p>
              }
              @if (modifiers().get(l.id); as mods) {
                <ul class="mods" data-testid="line-modifiers">
                  @for (m of mods; track m.id) {
                    <li class="mod">
                      <span>+ {{ m.name }}</span>
                      @if (!zero(m.gross_amount)) {
                        <span class="muted">{{ amountOf(m) | money }}</span>
                      }
                    </li>
                  }
                </ul>
              }
              @if (l.id === store.selectedLineId()) {
                <div class="line__actions">
                  <div class="qty" role="group" [attr.aria-label]="'pos.cart.quantity' | transloco">
                    @if (l.sell_by === 'UNIT') {
                      <p-button
                        icon="pi pi-minus"
                        severity="secondary"
                        [text]="true"
                        size="small"
                        [ariaLabel]="('pos.cart.decrease' | transloco) + ': ' + l.name"
                        data-testid="line-dec"
                        (onClick)="step(l, -1)"
                      />
                    }
                    <span class="qty__value" data-testid="line-qty">{{ l.quantity | qty }}</span>
                    @if (l.sell_by === 'UNIT') {
                      <p-button
                        icon="pi pi-plus"
                        severity="secondary"
                        [text]="true"
                        size="small"
                        [ariaLabel]="('pos.cart.increase' | transloco) + ': ' + l.name"
                        data-testid="line-inc"
                        (onClick)="step(l, 1)"
                      />
                    } @else {
                      <span class="muted uom">{{ l.uom }}</span>
                    }
                  </div>
                  <span class="spacer"></span>
                  <p-button
                    severity="secondary"
                    [text]="true"
                    size="small"
                    [label]="'common.edit' | transloco"
                    [ariaLabel]="('pos.cart.edit' | transloco) + ': ' + l.name"
                    data-testid="line-edit"
                    (onClick)="editLine.emit(l)"
                  />
                  <p-button
                    severity="secondary"
                    [text]="true"
                    size="small"
                    [disabled]="l.no_discount"
                    [label]="'pos.cart.lineDiscountBtn' | transloco"
                    [ariaLabel]="('pos.cart.discount' | transloco) + ': ' + l.name"
                    data-testid="line-discount"
                    (onClick)="discountLine.emit(l)"
                  />
                  <p-button
                    severity="danger"
                    [text]="true"
                    size="small"
                    [label]="'common.remove' | transloco"
                    [ariaLabel]="('common.remove' | transloco) + ': ' + l.name"
                    data-testid="line-remove"
                    (onClick)="removeLine.emit(l)"
                  />
                </div>
              }
            </li>
          }
        </ul>
      }

      <div class="pending" role="status" data-testid="cart-pending">
        @if (store.busy()) {
          <span class="pending__text">
            <i class="pi pi-spin pi-spinner" aria-hidden="true"></i>
            {{ 'pos.cart.updating' | transloco }}
          </span>
        }
      </div>

      @if (store.lines().length ? store.sale() : null; as s) {
        <div class="doc-discount">
          @if (s.document_discount; as d) {
            <p-tag
              severity="success"
              [value]="'pos.cart.docDiscount' | transloco: { amount: (d.amount | money) }"
              data-testid="doc-discount-tag"
            />
            <p-button
              icon="pi pi-times"
              severity="secondary"
              [text]="true"
              size="small"
              [ariaLabel]="'pos.discount.clear' | transloco"
              data-testid="doc-discount-clear"
              (onClick)="store.clearDocumentDiscount()"
            />
          }
          <p-button
            icon="pi pi-percentage"
            [label]="'pos.cart.docDiscountBtn' | transloco"
            severity="secondary"
            [outlined]="true"
            size="small"
            data-testid="doc-discount-open"
            (onClick)="discountDoc.emit()"
          />
          <kbd>F8</kbd>
        </div>
        <dl class="totals pos-till" data-testid="cart-totals">
          <div>
            <dt>{{ 'pos.totals.subtotal' | transloco }}</dt>
            <dd data-testid="total-subtotal">{{ gross() | money }}</dd>
          </div>
          @if (hasDiscount()) {
            <div>
              <dt>{{ 'pos.totals.discount' | transloco }}</dt>
              <dd data-testid="total-discount">-{{ s.discount_total | money }}</dd>
            </div>
          }
          @if (!s.prices_include_tax) {
            @for (t of s.tax_breakdown; track $index) {
              <div class="muted">
                <dt>{{ taxOf(t) }}</dt>
                <dd>{{ t.tax_amount | money }}</dd>
              </div>
            }
          }
          @let total = s.total | money;
          <div class="grand" [class.long]="total.length > 11">
            <dt>{{ 'pos.totals.total' | transloco }}</dt>
            <dd data-testid="total-total">{{ total }}</dd>
          </div>
          @if (s.prices_include_tax) {
            @for (t of s.tax_breakdown; track $index) {
              <div class="muted" data-testid="total-included-tax">
                <dt>
                  {{ 'pos.totals.includes' | transloco: { tax: taxOf(t) } }}
                </dt>
                <dd>{{ t.tax_amount | money }}</dd>
              </div>
            }
          }
        </dl>
      }
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      min-height: 0;
    }
    .cart {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      min-height: 0;
      height: 100%;
      padding-inline: 0.75rem;
    }
    .note {
      margin: 0.15rem 0 0;
      font-size: 0.875rem;
      overflow-wrap: anywhere;
    }
    .uom {
      margin-left: 0.3em;
    }
    .customer {
      font: inherit;
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.5rem 0.75rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-border-radius-md, 8px);
      background: transparent;
      color: var(--p-text-color);
      cursor: pointer;
      text-align: left;
    }
    .customer:hover {
      background: var(--p-content-hover-background);
    }
    .customer__name {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .customer__change {
      font-size: 0.875rem;
      font-weight: 500;
      color: var(--p-primary-color);
    }
    kbd {
      font-size: 0.75rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: 4px;
      padding: 0 0.3rem;
      color: var(--p-text-muted-color);
    }
    .empty {
      color: var(--p-text-muted-color);
      text-align: center;
      padding: 2rem 1rem;
      flex: 1;
      text-wrap: balance;
    }
    .lines {
      list-style: none;
      margin: 0;
      padding: 0;
      flex: 1;
      overflow-y: auto;
      min-height: 0;
    }
    /* Over the end of the list, so nothing moves; a quick answer never shows it. */
    .pending {
      position: relative;
      height: 0;
      margin-top: -0.5rem;
    }
    .pending__text {
      position: absolute;
      inset: auto 0 0.25rem 0;
      width: fit-content;
      margin-inline: auto;
      padding: 0.25rem 0.75rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-border-radius-md, 8px);
      background: var(--p-content-background);
      color: var(--p-text-color);
      font-size: 0.85rem;
      animation: appear 1ms 400ms both;
    }
    @keyframes appear {
      from {
        visibility: hidden;
      }
      to {
        visibility: visible;
      }
    }
    .line {
      position: relative;
      padding: 0.375rem 0.5rem;
      line-height: 1.3;
      border-bottom: 1px solid var(--p-content-border-color);
      cursor: pointer;
    }
    .line.selected {
      background: color-mix(in srgb, var(--p-primary-color) 10%, transparent);
      box-shadow: inset 0 0 0 2px var(--p-primary-color);
    }
    /* The muted tone falls short of AA over the tint. */
    .line.selected .muted {
      color: var(--p-text-color);
    }
    .line.selected .line__actions {
      --p-button-text-secondary-color: var(--p-text-color);
    }
    .line__main,
    .line__sub,
    .line__actions {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .line__main {
      justify-content: space-between;
    }
    .line__name {
      font: inherit;
      font-weight: 600;
      padding: 0;
      border: 0;
      background: none;
      color: inherit;
      text-align: left;
      cursor: pointer;
    }
    /* The whole line selects it; its own controls stay on top. */
    .line__name::after {
      content: '';
      position: absolute;
      inset: 0;
    }
    .line__name:focus-visible {
      outline: none;
    }
    .line__name:focus-visible::after {
      outline: 2px solid var(--p-primary-color);
      outline-offset: -2px;
    }
    .line__actions p-button {
      position: relative;
      z-index: 1;
    }
    .line__qty {
      color: var(--p-text-color);
      font-weight: 600;
    }
    .line__total {
      font-variant-numeric: tabular-nums;
    }
    .line__actions {
      flex-wrap: wrap;
      gap: 0.25rem;
      margin-top: 0.25rem;
    }
    .line__sub {
      font-size: 0.85rem;
      flex-wrap: wrap;
    }
    .mods {
      list-style: none;
      margin: 0;
      padding: 0 0 0 0.75rem;
      font-size: 0.85rem;
    }
    .mod {
      display: flex;
      justify-content: space-between;
      gap: 0.5rem;
      font-variant-numeric: tabular-nums;
    }
    .muted {
      color: var(--p-text-muted-color);
    }
    .qty {
      display: flex;
      align-items: center;
    }
    /* Pressed all day: 36 px with a mouse; the page gives 44 px to fingers. */
    @media not (any-pointer: coarse) {
      .line__actions ::ng-deep .p-button {
        min-height: 2.25rem;
      }
      .qty ::ng-deep .p-button {
        min-width: 2.25rem;
      }
    }
    .qty__value {
      min-width: 2.5rem;
      text-align: center;
      font-variant-numeric: tabular-nums;
      font-weight: 600;
    }
    .spacer {
      flex: 1;
    }
    .totals {
      margin: 0 -0.75rem;
      padding: 0.75rem 1rem 0;
    }
    .totals div {
      display: flex;
      justify-content: space-between;
      font-variant-numeric: tabular-nums;
    }
    .totals dt,
    .totals dd {
      margin: 0;
    }
    /* The figure of the whole screen, read by the customer too: as large as it fits. */
    .totals .grand {
      flex-wrap: wrap;
      align-items: baseline;
      column-gap: 0.75rem;
      font-weight: 700;
    }
    .totals .grand dt {
      font-size: 1.1rem;
    }
    .totals .grand dd {
      margin-left: auto;
      font-size: 3.25rem;
      line-height: 1.1;
      letter-spacing: -0.02em;
      white-space: nowrap;
    }
    .totals .grand.long dd {
      font-size: 2.25rem;
    }
    @media (max-height: 45rem) {
      .totals {
        padding-top: 0.5rem;
      }
      .totals .grand dd {
        font-size: 2.25rem;
      }
    }
    .doc-discount {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    /* Short windows (a phone on its side, a laptop at 200 %): the list has its full height and the panel scrolls. */
    @media (max-height: 37.5rem) and (max-width: 991px), (max-height: 28rem) {
      .cart {
        height: auto;
      }
      .lines {
        flex: none;
        overflow: visible;
      }
    }
    @media (min-width: 1600px) and (min-height: 45.01rem) {
      .totals .grand dd {
        font-size: 4.25rem;
      }
      .totals .grand.long dd {
        font-size: 3.25rem;
      }
    }
    /* With fingers alone there is no keyboard to press them on. */
    @media (pointer: coarse) {
      kbd {
        display: none;
      }
    }
    @media (any-pointer: coarse) {
      .customer {
        min-height: 2.75rem;
      }
    }
    /* One row at 360 px, with every button at 44 px or more; narrower, what does not fit stays on the right. */
    @media (max-width: 479px), (any-pointer: coarse) {
      .line__actions {
        justify-content: flex-end;
        gap: 0;
        --p-button-sm-padding-x: 0.35rem;
      }
      .qty__value {
        min-width: 2rem;
      }
    }
  `,
})
export class CartComponent {
  protected readonly store = inject(PosStore);

  readonly editLine = output<SaleLine>();
  readonly discountLine = output<SaleLine>();
  readonly removeLine = output<SaleLine>();
  readonly quantity = output<{ line: SaleLine; dir: 1 | -1 }>();
  readonly discountDoc = output<void>();
  readonly customer = output<void>();

  private readonly grouped = computed(() => groupModifierLines(this.store.lines()));
  /** The lines with their own controls; modifier sub-lines (CAT-05) are listed under them. */
  protected readonly parents = computed(() => this.grouped().parents);
  protected readonly modifiers = computed(() => this.grouped().modifiers);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  constructor() {
    effect(() => {
      const added = this.store.lastAdded();
      if (added) untracked(() => this.reveal(added.lineId, true));
    });
  }

  /** Brings a line into view once it is rendered; `flash` marks the one a product was just added to. */
  reveal(lineId: string | null = this.store.selectedLineId(), flash = false): void {
    if (!lineId) return;
    afterNextRender(
      () => {
        const el = this.host.nativeElement.querySelector<HTMLElement>(`[data-line="${lineId}"]`);
        el?.scrollIntoView?.({ block: 'nearest' });
        if (!flash || !el?.animate || matchMedia('(prefers-reduced-motion: reduce)').matches)
          return;
        el.animate(
          [{ backgroundColor: 'color-mix(in srgb, var(--p-primary-color) 40%, transparent)' }, {}],
          { duration: 700, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
        );
      },
      { injector: this.injector },
    );
  }

  /** The line opens with its controls: at the end of the list they would be out of sight. */
  protected select(lineId: string): void {
    this.store.selectedLineId.set(lineId);
    this.reveal(lineId);
  }

  protected zero(v: string): boolean {
    return isZero(v);
  }

  protected readonly amountOf = lineAmount;

  /** The products before any discount: less the discounts (and plus the taxes not in the prices) it is the total. */
  protected readonly gross = computed(() => {
    const s = this.store.sale();
    return s ? grossTotal(s, s.prices_include_tax) : '0';
  });

  protected readonly hasDiscount = computed(() => {
    const s = this.store.sale();
    return !!s && !isZero(s.discount_total);
  });

  protected taxOf(t: TaxBreakdownEntry): string {
    return taxLabel(t.name, t.rate, t.type === 'FIXED_PER_UNIT');
  }

  /** What is missing to charge this line, as far as was known when it was added: 'none', or the units there are. */
  protected shortage(l: SaleLine): string | null {
    const v = this.store.checkedStock()[l.variant_id];
    if (!v) return null;
    const available = toBig(v.stock_available);
    if (available.gte(toBig(l.quantity))) return null;
    return available.lte(0) ? 'none' : fromBig(available, 3);
  }

  protected step(line: SaleLine, dir: 1 | -1): void {
    this.quantity.emit({ line, dir });
  }
}
