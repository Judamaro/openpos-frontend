// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  OnDestroy,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { AuthStore } from '@core/auth/auth.store';
import { SessionService } from '@core/auth/session.service';
import { BusinessSettingsStore } from '@core/settings/business-settings.store';
import { TerminalStore } from '@core/terminal/terminal.store';
import { ThemeToggleComponent } from '@core/theme/theme-toggle.component';
import { CurrentCashSessionStore } from '@shared/cash/current-cash-session.store';
import { hasModifiers } from '@shared/catalog/modifiers';
import { MoneyPipe, formatMoney } from '@shared/pipes/money.pipe';
import { Sale, SaleLine } from '@shared/sales/sale.models';
import { SalesApi } from '@shared/sales/sales.api';
import { firstValueFrom } from 'rxjs';
import { ConfirmService } from '@shared/ui/confirm.service';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { CartComponent, stepQuantity } from '../components/cart.component';
import { CheckoutDialogComponent } from '../components/checkout-dialog.component';
import { CustomerDialogComponent } from '../components/customer-dialog.component';
import { DiscountDialogComponent } from '../components/discount-dialog.component';
import { LayawayCancelDialogComponent } from '../components/layaway-cancel-dialog.component';
import { LayawayAction, LayawaysDialogComponent } from '../components/layaways-dialog.component';
import { LineEditDialogComponent } from '../components/line-edit-dialog.component';
import { ParkDialogComponent } from '../components/park-dialog.component';
import { ParkedSalesDialogComponent } from '../components/parked-sales-dialog.component';
import { ProductSearchComponent } from '../components/product-search.component';
import { ReceiptDialogComponent } from '../components/receipt-dialog.component';
import { SplitDialogComponent } from '../components/split-dialog.component';
import { WeightDialogComponent } from '../components/weight-dialog.component';
import { ModifierChoice, ModifiersDialogComponent } from '../components/modifiers-dialog.component';
import { PosVariant } from '../data/models';
import { readPrintFlag } from '../data/print-flag';
import { PosStore, ScanResult } from '../state/pos.store';
import { ScannerService } from '../state/scanner.service';

/**
 * POS-01..06, PAG-01/02/05, TIC-01, CLI-01: the till. Search grid + scanner on the left, cart and totals on the
 * right (a bottom-bar tab on phones). Selling needs an OPEN cash session; otherwise the screen offers a way to /cash.
 *
 * A sale can be parked and resumed later (POS-02), or split into bills charged one after the other (POS-05).
 *
 * PAG-03: the checkout can start a layaway with a deposit instead; "Separados" lists the layaways of the branch, takes a
 * payment on one (the payment that reaches the balance completes it) or cancels it with a refund. Paying or cancelling
 * a layaway leaves the sale on screen alone.
 *
 * Shortcuts: F2 search, F4 customer, F8 document discount, F9 / F12 pay, +/- quantity of the selected line, Esc closes dialogs.
 */
@Component({
  selector: 'app-pos-page',
  imports: [
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    MoneyPipe,
    ThemeToggleComponent,
    EmptyStateComponent,
    StatusTagComponent,
    CartComponent,
    CheckoutDialogComponent,
    CustomerDialogComponent,
    DiscountDialogComponent,
    LayawayCancelDialogComponent,
    LayawaysDialogComponent,
    LineEditDialogComponent,
    ParkDialogComponent,
    ParkedSalesDialogComponent,
    ProductSearchComponent,
    ReceiptDialogComponent,
    SplitDialogComponent,
    WeightDialogComponent,
    ModifiersDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="top">
      <strong class="top__title">{{ 'pos.title' | transloco }}</strong>
      @if (cash.session(); as s) {
        <app-status-tag
          [status]="s.status"
          [label]="'cash.status.' + s.status | transloco"
          data-testid="pos-session-status"
        />
      }
      @if (store.splitInfo(); as sp) {
        <span class="split-tag" data-testid="pos-split-info">
          {{ 'pos.split.progress' | transloco: { part: sp.part, total: sp.total } }}
        </span>
      } @else if (store.splitStalled()) {
        <p-button
          icon="pi pi-refresh"
          [label]="'pos.split.retry' | transloco"
          severity="warn"
          [text]="true"
          size="small"
          [disabled]="store.busy()"
          data-testid="pos-split-retry"
          (onClick)="store.retrySplit()"
        />
      }
      <span class="spacer"></span>
      @if (cash.hasOpenSession() && !unboundSession() && !cash.takenByOther()) {
        <p-button
          icon="pi pi-clone"
          [label]="'pos.split.open' | transloco"
          [ariaLabel]="'pos.split.open' | transloco"
          styleClass="top__btn"
          severity="secondary"
          [text]="true"
          size="small"
          [disabled]="!canSplit()"
          data-testid="pos-split"
          (onClick)="splitOpen.set(true)"
        />
        <p-button
          icon="pi pi-pause"
          [label]="'pos.park.open' | transloco"
          [ariaLabel]="'pos.park.open' | transloco"
          styleClass="top__btn"
          severity="secondary"
          [text]="true"
          size="small"
          [disabled]="!canPark()"
          data-testid="pos-park"
          (onClick)="parkOpen.set(true)"
        />
        <p-button
          icon="pi pi-list"
          [label]="'pos.parked.open' | transloco"
          [ariaLabel]="'pos.parked.open' | transloco"
          styleClass="top__btn"
          severity="secondary"
          [text]="true"
          size="small"
          data-testid="pos-parked"
          (onClick)="parkedOpen.set(true)"
        />
        <p-button
          icon="pi pi-bookmark"
          [label]="'pos.layaways.open' | transloco"
          [ariaLabel]="'pos.layaways.open' | transloco"
          styleClass="top__btn"
          severity="secondary"
          [text]="true"
          size="small"
          data-testid="pos-layaways"
          (onClick)="layawaysOpen.set(true)"
        />
      }
      @if (cash.hasOpenSession()) {
        <p-button
          icon="pi pi-times"
          [label]="'pos.discard' | transloco"
          severity="secondary"
          [text]="true"
          size="small"
          [disabled]="!canDiscard()"
          data-testid="pos-discard"
          (onClick)="discard()"
        />
      }
      <a routerLink="/cash" class="top__link" data-testid="pos-to-cash">
        <i class="pi pi-wallet" aria-hidden="true"></i>
        <span class="top__link-text">{{ 'nav.cash' | transloco }}</span>
      </a>
      @if (auth.hasPermission('reports.dashboard.read')) {
        <a routerLink="/dashboard" class="top__link">
          <i class="pi pi-home" aria-hidden="true"></i>
          <span class="top__link-text">{{ 'nav.dashboard' | transloco }}</span>
        </a>
      }
      <app-theme-toggle />
    </header>

    @if (!cash.loaded()) {
      <p class="center">{{ 'common.loading' | transloco }}</p>
    } @else if (!cash.registerId()) {
      <app-empty-state
        icon="pi-desktop"
        [title]="'pos.noTerminal.title' | transloco"
        [description]="'pos.noTerminal.description' | transloco"
      />
    } @else if (unboundSession()) {
      <app-empty-state
        icon="pi-sign-in"
        [title]="'pos.unboundSession.title' | transloco"
        [description]="'pos.unboundSession.description' | transloco"
      >
        <p-button
          icon="pi pi-sign-in"
          [label]="'pos.unboundSession.cta' | transloco"
          (onClick)="signInHere()"
          data-testid="pos-sign-in-here"
        />
      </app-empty-state>
    } @else if (cash.takenByOther()) {
      <app-empty-state
        icon="pi-users"
        [title]="'cash.takenByOther.title' | transloco"
        [description]="'cash.takenByOther.description' | transloco"
      >
        <p-button
          icon="pi pi-sign-in"
          [label]="'cash.takenByOther.cta' | transloco"
          (onClick)="signInHere()"
          data-testid="pos-switch-user"
        />
      </app-empty-state>
    } @else if (!cash.hasOpenSession()) {
      <app-empty-state
        icon="pi-lock"
        [title]="'pos.noSession.title' | transloco"
        [description]="
          (cash.status() === 'CLOSING' ? 'pos.noSession.closing' : 'pos.noSession.description')
            | transloco
        "
      >
        <a routerLink="/cash" data-testid="pos-open-cash">
          <p-button icon="pi pi-wallet" [label]="'pos.noSession.cta' | transloco" />
        </a>
      </app-empty-state>
    } @else {
      <div class="body" [class.show-cart]="tab() === 'cart'">
        <section class="catalog">
          @if (notFound(); as code) {
            <p-message
              severity="warn"
              [closable]="true"
              (onClose)="notFound.set(null)"
              data-testid="pos-not-found"
            >
              {{ 'pos.scan.notFound' | transloco: { code } }}
              @if (auth.hasPermission('catalog.products.create')) {
                <a routerLink="/catalog/products/new" class="inline-link">
                  {{ 'pos.scan.createProduct' | transloco }}
                </a>
              }
            </p-message>
          }
          <app-product-search #search [initialQuery]="searchSeed()" (pick)="onPick($event)" />
        </section>
        <aside class="cart">
          <app-cart
            (editLine)="openLine($event)"
            (discountLine)="openLineDiscount($event)"
            (discountDoc)="openDocDiscount()"
            (customer)="customerOpen.set(true)"
          />
          <p-button
            styleClass="pay"
            icon="pi pi-check-circle"
            size="large"
            [label]="('pos.pay' | transloco) + ' · F12'"
            [disabled]="!canPay()"
            data-testid="pos-pay"
            (onClick)="pay()"
          />
        </aside>
      </div>
      <nav class="tabs" [attr.aria-label]="'pos.tabs.label' | transloco">
        <button
          type="button"
          [class.active]="tab() === 'catalog'"
          data-testid="tab-catalog"
          (click)="tab.set('catalog')"
        >
          <i class="pi pi-search" aria-hidden="true"></i> {{ 'pos.tabs.products' | transloco }}
        </button>
        <button
          type="button"
          [class.active]="tab() === 'cart'"
          data-testid="tab-cart"
          (click)="tab.set('cart')"
        >
          <i class="pi pi-shopping-cart" aria-hidden="true"></i>
          {{ 'pos.tabs.cart' | transloco }} ({{ store.itemCount() }})
          @if (store.sale(); as s) {
            · {{ s.total | money }}
          }
        </button>
      </nav>
    }

    <app-customer-dialog [(visible)]="customerOpen" (chosen)="store.setCustomer($event)" />
    <app-line-edit-dialog [(visible)]="lineOpen" [line]="activeLine()" />
    <app-discount-dialog [(visible)]="discountOpen" [line]="discountLine()" />
    <app-weight-dialog
      [(visible)]="weightOpen"
      [variant]="weightVariant()"
      (confirmed)="onWeight($event)"
    />
    <app-modifiers-dialog
      [visible]="modifiersOpen()"
      (visibleChange)="onModifiersVisible($event)"
      [variant]="modifiersVariant()"
      [extrasOnly]="modifiersExtrasOnly()"
      (confirmed)="onModifiers($event)"
    />
    <app-park-dialog [(visible)]="parkOpen" />
    <app-parked-sales-dialog [(visible)]="parkedOpen" />
    <app-split-dialog [(visible)]="splitOpen" />
    <app-checkout-dialog
      [(visible)]="checkoutOpen"
      (completed)="onCompleted($event)"
      (chooseCustomer)="chooseCustomerFromCheckout()"
    />
    <app-layaways-dialog [(visible)]="layawaysOpen" (action)="onLayawayAction($event)" />
    <app-checkout-dialog
      [(visible)]="layawayPayOpen"
      [payFor]="layawaySale()"
      (completed)="onLayawayPaid($event)"
      (layawayChanged)="reloadLayaway($event)"
    />
    <app-layaway-cancel-dialog
      [(visible)]="layawayCancelOpen"
      [sale]="layawaySale()"
      (cancelled)="onLayawayCancelled()"
      (changed)="reloadLayaway($event)"
    />
    <app-receipt-dialog
      [(visible)]="layawayReceiptOpen"
      [sale]="layawayReceipt()"
      [autoPrint]="autoPrint()"
      doneLabel="common.close"
      doneIcon="pi pi-check"
      (newSale)="layawayReceiptOpen.set(false)"
    />
    <app-receipt-dialog
      [(visible)]="receiptOpen"
      [sale]="store.completed()"
      [autoPrint]="autoPrint()"
      (newSale)="newSale()"
    />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      min-height: 0;
      flex: 1;
    }
    .top {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.4rem 0.75rem;
      background: var(--p-content-background);
      border-bottom: 1px solid var(--p-content-border-color);
    }
    .top__title {
      font-size: 1.05rem;
    }
    .top__link {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      color: var(--p-text-color);
      text-decoration: none;
      padding: 0.3rem 0.5rem;
      border-radius: var(--p-border-radius-md, 8px);
    }
    .top__link:hover {
      background: var(--p-content-hover-background);
    }
    .spacer {
      flex: 1;
    }
    .split-tag {
      font-size: 0.85rem;
      font-weight: 600;
      padding: 0.15rem 0.5rem;
      border-radius: 999px;
      background: var(--p-primary-100, var(--p-content-hover-background));
      color: var(--p-primary-700, var(--p-primary-color));
    }
    .center {
      text-align: center;
      padding: 2rem;
    }
    .body {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: minmax(0, 1fr) 26rem;
      gap: 0.75rem;
      padding: 0.75rem;
    }
    .catalog,
    .cart {
      min-height: 0;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      background: var(--p-content-background);
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-border-radius-lg, 10px);
      padding: 0.75rem;
    }
    .catalog {
      overflow: hidden;
    }
    .catalog app-product-search {
      flex: 1;
      min-height: 0;
    }
    .cart app-cart {
      flex: 1;
      min-height: 0;
    }
    :host ::ng-deep .pay {
      width: 100%;
    }
    .inline-link {
      margin-left: 0.5rem;
      color: var(--p-primary-color);
    }
    .tabs {
      display: none;
    }
    @media (max-width: 991px) {
      .body {
        grid-template-columns: minmax(0, 1fr);
        padding: 0.5rem;
        padding-bottom: 3.75rem;
      }
      .body .cart {
        display: none;
      }
      .body.show-cart .cart {
        display: flex;
      }
      .body.show-cart .catalog {
        display: none;
      }
      .tabs {
        position: fixed;
        inset: auto 0 0 0;
        display: grid;
        grid-template-columns: 1fr 1fr;
        background: var(--p-content-background);
        border-top: 1px solid var(--p-content-border-color);
        z-index: 5;
      }
      .tabs button {
        padding: 0.9rem 0.5rem;
        border: 0;
        background: transparent;
        color: var(--p-text-color);
        font-weight: 600;
        cursor: pointer;
      }
      .tabs button.active {
        color: var(--p-primary-color);
        box-shadow: inset 0 3px 0 var(--p-primary-color);
      }
      .top__link-text {
        display: none;
      }
      :host ::ng-deep .top__btn .p-button-label {
        display: none;
      }
    }
  `,
})
export class PosPage implements OnInit, OnDestroy {
  protected readonly store = inject(PosStore);
  protected readonly cash = inject(CurrentCashSessionStore);
  protected readonly auth = inject(AuthStore);
  private readonly terminal = inject(TerminalStore);
  private readonly session = inject(SessionService);
  private readonly scanner = inject(ScannerService);
  private readonly confirm = inject(ConfirmService);
  private readonly sales = inject(SalesApi);
  private readonly business = inject(BusinessSettingsStore);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);
  private readonly search = viewChild<ProductSearchComponent>('search');

  protected readonly tab = signal<'catalog' | 'cart'>('catalog');
  protected readonly customerOpen = signal(false);
  protected readonly lineOpen = signal(false);
  protected readonly discountOpen = signal(false);
  protected readonly weightOpen = signal(false);
  protected readonly modifiersOpen = signal(false);
  protected readonly checkoutOpen = signal(false);
  protected readonly receiptOpen = signal(false);
  protected readonly parkOpen = signal(false);
  protected readonly parkedOpen = signal(false);
  protected readonly splitOpen = signal(false);
  protected readonly layawaysOpen = signal(false);
  protected readonly layawayPayOpen = signal(false);
  protected readonly layawayCancelOpen = signal(false);
  protected readonly layawayReceiptOpen = signal(false);
  /** The layaway being paid or cancelled (read just before, so its version is current). */
  protected readonly layawaySale = signal<Sale | null>(null);
  /** Bumped each time a layaway is picked: a late recovery read of an earlier opening is ignored. */
  private layawayOpening = 0;
  /** The receipt of a payment on a layaway: it still has a balance, or it was just completed. */
  protected readonly layawayReceipt = signal<Sale | null>(null);
  protected readonly activeLine = signal<SaleLine | null>(null);
  protected readonly discountLine = signal<SaleLine | null>(null);
  protected readonly weightVariant = signal<PosVariant | null>(null);
  /**
   * Products waiting for their modifiers (CAT-05), in the order they came (two quick scans each get their turn); the
   * first one is in the picker. Each keeps its weight or scanned code and the sale on screen when it was asked for.
   */
  private modifierQueue: ModifierRequest[] = [];
  protected readonly modifiersVariant = signal<PosVariant | null>(null);
  /** The scanned code carries its own price or weight: the picker shows only what the extras add. */
  protected readonly modifiersExtrasOnly = signal(false);
  protected readonly notFound = signal<string | null>(null);
  protected readonly searchSeed = signal('');
  protected readonly autoPrint = signal(false);

  /**
   * This browser is paired, but the user signed in before it was (or on another terminal): the backend takes the
   * terminal of a sale from the session, so every sale would fail with NO_OPEN_CASH_SESSION.
   */
  protected readonly unboundSession = computed(() => {
    const paired = this.terminal.terminalId();
    return !!paired && this.auth.terminalId() !== paired;
  });
  protected readonly canPay = computed(() => this.store.lines().length > 0 && !this.store.busy());
  protected readonly canPark = computed(() => this.store.lines().length > 0 && !this.store.busy());
  /**
   * A part of a split is not split again (the backend allows it, but the bills would get hard to follow), and no other
   * sale is split while a split still has bills to charge.
   */
  protected readonly canSplit = computed(
    () => this.store.lines().length > 0 && !this.store.busy() && !this.store.splitPending(),
  );
  protected readonly canDiscard = computed(
    () => !!this.store.sale() || !!this.store.pendingCustomer(),
  );
  private readonly dialogOpen = computed(
    () =>
      this.customerOpen() ||
      this.lineOpen() ||
      this.discountOpen() ||
      this.weightOpen() ||
      this.modifiersOpen() ||
      this.checkoutOpen() ||
      this.receiptOpen() ||
      this.parkOpen() ||
      this.parkedOpen() ||
      this.splitOpen() ||
      this.layawaysOpen() ||
      this.layawayPayOpen() ||
      this.layawayCancelOpen() ||
      this.layawayReceiptOpen(),
  );

  constructor() {
    this.scanner.scans$.pipe(takeUntilDestroyed()).subscribe((code) => void this.onScan(code));
    effect(() => {
      // A receipt handed over without the checkout (a deposit whose answer was lost, found on restore or reload).
      const done = this.store.completed();
      untracked(() => {
        if (done && !this.receiptOpen()) {
          this.checkoutOpen.set(false);
          this.onCompleted(done);
        }
      });
    });
    effect(() => {
      // Both are tracked: the cash session loads after the first run, and the scanner must turn on then.
      const enabled = !this.dialogOpen() && this.cash.hasOpenSession();
      untracked(() => (this.scanner.enabled = enabled));
    });
  }

  async ngOnInit(): Promise<void> {
    this.scanner.start();
    await this.cash.refresh();
    if (this.cash.hasOpenSession()) await this.store.restore();
  }

  ngOnDestroy(): void {
    this.scanner.stop();
  }

  // ---- actions -----------------------------------------------------------------------------------------------------

  /** Signs out and opens the PIN screen, so the next session is bound to this terminal. */
  protected signInHere(): Promise<void> {
    return this.session.switchCashier();
  }

  protected async onScan(code: string): Promise<void> {
    if (!this.cash.hasOpenSession() || this.unboundSession()) return;
    this.notFound.set(null);
    this.onScanResult(await this.store.addCode(code));
  }

  private onScanResult(r: ScanResult): void {
    switch (r.kind) {
      case 'prompt':
        this.weightVariant.set(r.variant);
        this.weightOpen.set(true);
        break;
      case 'modifiers':
        this.askModifiers(r.variant, { code: r.code, embedded: r.embedded });
        break;
      case 'notFound':
        this.notFound.set(r.code);
        break;
      case 'ambiguous':
        this.searchSeed.set(r.code);
        this.tab.set('catalog');
        this.toast.add({
          severity: 'info',
          summary: this.i18n.translate('pos.scan.ambiguous', { code: r.code }),
          life: 5000,
        });
        break;
      default:
        break;
    }
  }

  protected async onPick(v: PosVariant): Promise<void> {
    if (v.sell_by === 'WEIGHT') {
      this.weightVariant.set(v);
      this.weightOpen.set(true);
      return;
    }
    if (hasModifiers(v.modifier_groups)) {
      this.askModifiers(v, {});
      return;
    }
    await this.store.addVariant(v);
    this.search()?.focus();
  }

  protected async onWeight(e: { variant: PosVariant; quantity: string }): Promise<void> {
    if (hasModifiers(e.variant.modifier_groups)) {
      this.askModifiers(e.variant, { quantity: e.quantity });
      return;
    }
    await this.store.addVariant(e.variant, e.quantity);
    this.search()?.focus();
  }

  private askModifiers(
    variant: PosVariant,
    from: { quantity?: string; code?: string; embedded?: boolean },
  ): void {
    this.modifierQueue.push({ variant, ...from, same: this.store.onScreen() });
    if (this.modifierQueue.length === 1) this.showNextModifiers();
  }

  private showNextModifiers(): void {
    const next = this.modifierQueue[0];
    if (!next) return;
    this.modifiersVariant.set(next.variant);
    this.modifiersExtrasOnly.set(!!next.embedded);
    this.modifiersOpen.set(true);
  }

  /** The picker closed (confirmed or cancelled): the next product in line, if any, gets its turn. */
  protected onModifiersVisible(open: boolean): void {
    this.modifiersOpen.set(open);
    if (open) return;
    this.modifierQueue.shift();
    // After the dialog finished closing, so it opens again for the next product.
    if (this.modifierQueue.length) setTimeout(() => this.showNextModifiers());
  }

  /**
   * A scanned product goes back by its code (embedded price or weight kept); a picked one by its variant. Either goes
   * to the sale that was on screen when the picker opened, or nowhere (with a notice) if another one replaced it.
   */
  protected async onModifiers(e: ModifierChoice): Promise<void> {
    const req = this.modifierQueue[0];
    if (!req) return;
    if (req.code)
      this.onScanResult(await this.store.addCode(req.code, e.modifiers, req.same, req.variant.id));
    else await this.store.addVariant(e.variant, req.quantity, e.modifiers, req.same);
    this.search()?.focus();
  }

  protected openLine(l: SaleLine): void {
    this.activeLine.set(l);
    this.lineOpen.set(true);
  }

  protected openLineDiscount(l: SaleLine): void {
    this.discountLine.set(l);
    this.discountOpen.set(true);
  }

  protected openDocDiscount(): void {
    if (this.store.lines().length === 0) return;
    this.discountLine.set(null);
    this.discountOpen.set(true);
  }

  protected pay(): void {
    if (!this.canPay()) return;
    this.checkoutOpen.set(true);
  }

  /** A layaway needs a customer: the finder opens; the cashier pays again once one is chosen. */
  protected chooseCustomerFromCheckout(): void {
    this.checkoutOpen.set(false);
    this.customerOpen.set(true);
  }

  /** The receipt of the sale just completed (or layaway just started); handed over once, whichever path comes first. */
  protected onCompleted(_sale: Sale): void {
    if (this.receiptOpen()) return;
    this.search()?.refresh(); // the stock shown in the catalog changed
    this.autoPrint.set(readPrintFlag());
    this.receiptOpen.set(true);
  }

  // ---- layaways (PAG-03) ---------------------------------------------------------------------------------------------

  protected onLayawayAction(a: LayawayAction): void {
    this.layawayOpening++;
    this.layawaySale.set(a.sale);
    if (a.kind === 'pay') this.layawayPayOpen.set(true);
    else this.layawayCancelOpen.set(true);
  }

  /** A payment was taken: its receipt shows the new balance, or the ticket when it completed the sale. */
  protected onLayawayPaid(sale: Sale): void {
    this.layawaySale.set(null);
    if (sale.status === 'COMPLETED') this.search()?.refresh(); // the reserved stock left the shelf
    this.layawayReceipt.set(sale);
    this.autoPrint.set(readPrintFlag());
    this.layawayReceiptOpen.set(true);
    void this.cash.refresh();
  }

  protected onLayawayCancelled(): void {
    this.layawaySale.set(null);
    this.search()?.refresh(); // the reservation was released
    void this.cash.refresh();
    this.toast.add({
      severity: 'success',
      summary: this.i18n.translate('pos.layawayCancel.done'),
      life: 4000,
    });
  }

  /**
   * The layaway changed (412) or a payment's outcome is unknown: it is read again. Same version: nothing was applied,
   * and the dialog stays with what was typed. Another version: something was applied (maybe this very payment), so the
   * dialog closes and the cashier sees the current balance, instead of sending the same payment again.
   */
  protected async reloadLayaway(id: string): Promise<void> {
    const before = this.layawaySale();
    const opening = this.layawayOpening;
    let s: Sale;
    try {
      s = await firstValueFrom(this.sales.get(id));
    } catch {
      return; // unreadable for now: the dialog keeps the attempt, a new confirmation reuses its key
    }
    // An answer for an earlier opening (even of the same layaway) never touches the dialog opened since.
    if (opening !== this.layawayOpening || this.layawaySale()?.id !== id) return;
    if (s.status === 'PARTIALLY_PAID' && s.version === before?.version) {
      this.layawaySale.set(s);
      return;
    }
    this.layawayPayOpen.set(false);
    this.layawayCancelOpen.set(false);
    this.layawaySale.set(null);
    if (s.status === 'COMPLETED') {
      // Paid off (maybe by this very payment): its ticket is shown, as after an acknowledged payment.
      this.onLayawayPaid(s);
      return;
    }
    if (s.status === 'CANCELLED') {
      // Cancelled (maybe by this very request): cash and catalog are refreshed as after an acknowledged one.
      this.onLayawayCancelled();
      return;
    }
    this.toast.add({
      severity: 'warn',
      summary: this.i18n.translate('pos.layaways.changed'),
      detail:
        s.status === 'PARTIALLY_PAID'
          ? this.i18n.translate('pos.layaways.changedBalance', {
              balance: formatMoney(
                s.layaway_balance,
                s.currency,
                this.business.minorUnits(),
                this.business.locale(),
              ),
            })
          : this.i18n.translate(`salesHistory.status.${s.status}`),
      life: 8000,
    });
  }

  protected async newSale(): Promise<void> {
    this.receiptOpen.set(false);
    this.tab.set('catalog');
    await this.store.newSale();
    this.search()?.focus();
  }

  protected async discard(): Promise<void> {
    const ok = await this.confirm.ask({
      message: this.i18n.translate('pos.discardConfirm'),
      danger: true,
    });
    if (ok) await this.store.discard();
  }

  // ---- keyboard ----------------------------------------------------------------------------------------------------

  @HostListener('document:keydown', ['$event'])
  protected onKey(e: KeyboardEvent): void {
    if (!this.cash.hasOpenSession() || this.dialogOpen() || e.ctrlKey || e.altKey || e.metaKey)
      return;
    switch (e.key) {
      case 'F2':
        e.preventDefault();
        this.tab.set('catalog');
        setTimeout(() => this.search()?.focus());
        return;
      case 'F4':
        e.preventDefault();
        this.customerOpen.set(true);
        return;
      case 'F8':
        e.preventDefault();
        this.openDocDiscount();
        return;
      case 'F9':
      case 'F12':
        e.preventDefault();
        this.pay();
        return;
      case '+':
      case '-': {
        if (isTyping(e.target)) return;
        const line = this.store.selectedLine();
        if (!line) return;
        e.preventDefault();
        void this.store.setQuantity(line, stepQuantity(line, e.key === '+' ? 1 : -1));
        return;
      }
      default:
        return;
    }
  }
}

interface ModifierRequest {
  variant: PosVariant;
  quantity?: string;
  code?: string;
  /** The scanned code embeds a price or a weight. */
  embedded?: boolean;
  /** The sale on screen when the picker was asked for. */
  same: () => boolean;
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return (
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT' ||
    el.isContentEditable
  );
}
