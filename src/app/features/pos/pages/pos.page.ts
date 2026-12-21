// SPDX-License-Identifier: AGPL-3.0-or-later
import { DOCUMENT } from '@angular/common';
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
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MenuItem, MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { MenuModule } from 'primeng/menu';
import { MessageModule } from 'primeng/message';
import { ToastModule } from 'primeng/toast';
import { FocusReturnService } from '@core/a11y/focus-return.service';
import { AuthStore } from '@core/auth/auth.store';
import { SessionService } from '@core/auth/session.service';
import { OverrideService } from '@core/override/override.service';
import { BusinessSettingsStore } from '@core/settings/business-settings.store';
import { TerminalStore } from '@core/terminal/terminal.store';
import { ThemeToggleComponent } from '@core/theme/theme-toggle.component';
import { CurrentCashSessionStore } from '@shared/cash/current-cash-session.store';
import { SessionHolderActionsComponent } from '@shared/cash/session-holder-actions.component';
import { hasModifiers } from '@shared/catalog/modifiers';
import { MoneyPipe, formatMoney } from '@shared/pipes/money.pipe';
import { groupModifierLines } from '@shared/sales/modifier-lines';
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
import { LineEditDialogComponent, quantityProblem } from '../components/line-edit-dialog.component';
import { ParkDialogComponent } from '../components/park-dialog.component';
import { ParkedSalesDialogComponent } from '../components/parked-sales-dialog.component';
import { ProductSearchComponent } from '../components/product-search.component';
import { ReceiptDialogComponent } from '../components/receipt-dialog.component';
import { ShortcutsDialogComponent } from '../components/shortcuts-dialog.component';
import { SplitDialogComponent } from '../components/split-dialog.component';
import { WeightDialogComponent } from '../components/weight-dialog.component';
import { ModifierChoice, ModifiersDialogComponent } from '../components/modifiers-dialog.component';
import { hasFinePointer } from '../components/list-keys';
import { PosVariant } from '../data/models';
import { readRegisterName, writeRegisterName } from '../data/register-name';
import { readPrintFlag } from '../data/print-flag';
import { PendingCustomer, PosStore, ScanResult, canRestoreLine } from '../state/pos.store';
import { playScanError, readScanSound, writeScanSound } from '../data/scan-sound';
import { ScannerMode, ScannerService } from '../state/scanner.service';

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
 * Shortcuts: `onKey`, listed for the cashier in `ShortcutsDialogComponent` (`?`).
 */
@Component({
  selector: 'app-pos-page',
  imports: [
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    MenuModule,
    MessageModule,
    ToastModule,
    MoneyPipe,
    ThemeToggleComponent,
    EmptyStateComponent,
    SessionHolderActionsComponent,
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
    ShortcutsDialogComponent,
    SplitDialogComponent,
    WeightDialogComponent,
    ModifiersDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="top">
      <h1 class="top__title">{{ 'pos.title' | transloco }}</h1>
      @if (cash.session(); as s) {
        <app-status-tag
          [status]="s.status"
          [label]="'cash.status.' + s.status | transloco"
          data-testid="pos-session-status"
        />
      }
      <span class="who" data-testid="pos-who">{{ who() }}</span>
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
      <p-button
        class="top__menu"
        icon="pi pi-bars"
        [label]="'pos.menu' | transloco"
        severity="secondary"
        [text]="true"
        aria-haspopup="menu"
        data-testid="pos-menu"
        (onClick)="menu.toggle($event)"
      />
      @if (cash.canSell() && !unboundSession() && !cash.takenByOther()) {
        <p-button
          icon="pi pi-list"
          [label]="parkedLabel()"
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
      <a
        routerLink="/cash"
        class="top__link"
        [attr.aria-label]="'nav.cash' | transloco"
        data-testid="pos-to-cash"
      >
        <i class="pi pi-wallet" aria-hidden="true"></i>
        <span class="top__link-text">{{ 'nav.cash' | transloco }}</span>
      </a>
      @if (auth.hasPermission('reports.dashboard.read')) {
        <a
          routerLink="/dashboard"
          class="top__link"
          [attr.aria-label]="'nav.dashboard' | transloco"
        >
          <i class="pi pi-home" aria-hidden="true"></i>
          <span class="top__link-text">{{ 'nav.dashboard' | transloco }}</span>
        </a>
      }
      @if (keyboard && cash.canSell()) {
        <p-button
          icon="pi pi-question-circle"
          styleClass="top__btn"
          severity="secondary"
          [rounded]="true"
          [text]="true"
          [ariaLabel]="'pos.shortcuts.title' | transloco"
          data-testid="pos-shortcuts"
          (onClick)="shortcutsOpen.set(true)"
        />
      }
      <app-theme-toggle />
    </header>
    <p-menu #menu [popup]="true" [model]="menuItems()" appendTo="self" />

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
        <app-session-holder-actions action="release" [outlined]="true" />
      </app-empty-state>
    } @else if (cash.released()) {
      <app-empty-state
        icon="pi-unlock"
        [title]="'cash.released.title' | transloco"
        [description]="
          'cash.released.description' | transloco: { name: cash.session()?.opened_by_name ?? '—' }
        "
        data-testid="pos-released"
      >
        <app-session-holder-actions action="claim" (changed)="onSessionTaken()" />
      </app-empty-state>
    } @else if (cash.hasOpenSession() && cash.openedByOther()) {
      <app-empty-state
        icon="pi-users"
        [title]="'cash.takenByOther.title' | transloco"
        [description]="
          'pos.openedByOther.description' | transloco: { name: cash.holderName() ?? '—' }
        "
        data-testid="pos-opened-by-other"
      >
        <a routerLink="/cash" data-testid="pos-go-to-cash">
          <p-button icon="pi pi-wallet" [label]="'pos.openedByOther.cta' | transloco" />
        </a>
        <app-session-holder-actions action="release" [outlined]="true" />
        <p-button
          icon="pi pi-sign-in"
          severity="secondary"
          [outlined]="true"
          [label]="'cash.takenByOther.cta' | transloco"
          (onClick)="signInHere()"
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
      <div
        class="body"
        [class.show-cart]="tab() === 'cart'"
        [class.has-notice]="notFound() !== null || !!notAdded()"
      >
        <section class="catalog" [attr.aria-label]="'pos.tabs.products' | transloco">
          <app-product-search #search (pick)="onPick($event)" (code)="onTypedCode($event)" />
        </section>
        <section class="cart" [attr.aria-label]="'pos.tabs.cart' | transloco">
          <div class="sale-actions" role="group" [attr.aria-label]="'pos.saleActions' | transloco">
            <p-button
              icon="pi pi-clone"
              [label]="'pos.split.open' | transloco"
              [ariaLabel]="'pos.split.open' | transloco"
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
              severity="secondary"
              [text]="true"
              size="small"
              [disabled]="!canPark()"
              data-testid="pos-park"
              (onClick)="parkOpen.set(true)"
            />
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
          </div>
          <app-cart
            (editLine)="openLine($event)"
            (discountLine)="openLineDiscount($event)"
            (discountDoc)="openDocDiscount()"
            (customer)="customerOpen.set(true)"
            (removeLine)="onRemove($event)"
            (quantity)="onStep($event.line, $event.dir)"
          />
          <p-button
            class="pos-till"
            styleClass="pay"
            icon="pi pi-check-circle"
            size="large"
            [label]="('pos.pay' | transloco) + (keyboard ? ' · F12' : '')"
            [disabled]="!canPay()"
            data-testid="pos-pay"
            (onClick)="pay()"
          />
        </section>
        @if (notFound() !== null || notAdded()) {
          <div class="notice">
            @if (notAdded(); as f) {
              <p-message
                severity="error"
                [closable]="true"
                (onClose)="notAdded.set(null)"
                data-testid="pos-not-added"
              >
                {{
                  (f.codes.length === 1 ? 'pos.scan.notAdded' : 'pos.scan.notAddedMany')
                    | transloco: { code: f.codes.join(', '), reason: f.reason }
                }}
                <p-button
                  type="button"
                  icon="pi pi-refresh"
                  size="small"
                  severity="danger"
                  [outlined]="true"
                  [label]="'pos.search.retry' | transloco"
                  [disabled]="store.busy()"
                  data-testid="pos-not-added-retry"
                  (onClick)="retryScans()"
                />
              </p-message>
            }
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
          </div>
        }
      </div>
      <nav class="tabs" [attr.aria-label]="'pos.tabs.label' | transloco">
        <button
          type="button"
          [class.active]="tab() === 'catalog'"
          [attr.aria-current]="tab() === 'catalog' ? 'true' : null"
          data-testid="tab-catalog"
          (click)="tab.set('catalog')"
        >
          <i class="pi pi-search" aria-hidden="true"></i> {{ 'pos.tabs.products' | transloco }}
        </button>
        <button
          type="button"
          [class.active]="tab() === 'cart'"
          [attr.aria-current]="tab() === 'cart' ? 'true' : null"
          data-testid="tab-cart"
          (click)="showCart()"
        >
          <i class="pi pi-shopping-cart" aria-hidden="true"></i>
          {{ 'pos.tabs.cart' | transloco }} ({{ store.itemCount() }})
          @if (store.sale(); as s) {
            · {{ s.total | money }}
          }
        </button>
      </nav>
    }

    <p class="sr-only" aria-live="polite" data-testid="pos-announce">{{ announcement() }}</p>

    <!-- Not stacked with the dialogs: a toast over one would stop Esc from closing it. -->
    <p-toast key="pos-scan" position="top-center" [autoZIndex]="false" [style]="{ zIndex: 9999 }" />
    <p-toast key="pos-undo" position="bottom-left" class="pos-undo">
      <ng-template #message let-m>
        <div class="undo" data-testid="pos-undo-toast">
          <span>{{ m.summary }}</span>
          @if (m.data) {
            <p-button
              type="button"
              icon="pi pi-undo"
              size="small"
              [outlined]="true"
              [label]="'pos.cart.undo' | transloco"
              data-testid="pos-undo"
              (onClick)="m.data()"
            />
          }
        </div>
      </ng-template>
    </p-toast>

    <app-customer-dialog
      [visible]="customerOpen()"
      (visibleChange)="onCustomerVisible($event)"
      [removable]="store.hasCustomer()"
      (chosen)="onCustomer($event)"
    />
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
    <app-shortcuts-dialog
      [(visible)]="shortcutsOpen"
      [sound]="scanSound()"
      (soundChange)="setScanSound($event)"
    />
    <app-park-dialog [(visible)]="parkOpen" />
    <app-parked-sales-dialog #parkedSales [(visible)]="parkedOpen" />
    <app-split-dialog [(visible)]="splitOpen" />
    <app-checkout-dialog
      [(visible)]="checkoutOpen"
      (completed)="onCompleted($event)"
      (showLine)="showLineFromCheckout($event)"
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
      #layawayTicket
      [(visible)]="layawayReceiptOpen"
      [sale]="layawayReceipt()"
      [autoPrint]="autoPrint()"
      doneLabel="common.close"
      doneIcon="pi pi-check"
      (newSale)="layawayReceiptOpen.set(false)"
    />
    <app-receipt-dialog
      #ticket
      [(visible)]="receiptOpen"
      [sale]="store.completed()"
      [split]="store.splitInfo()"
      (registerName)="registerName.set($event)"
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
    .top,
    .sale-actions {
      --p-button-sm-font-size: 0.875rem;
    }
    .top > * {
      flex: none;
    }
    .top .top__title {
      flex: 0 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .top .spacer {
      flex: 1;
    }
    .top .who {
      flex: 0 10 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--p-text-muted-color);
      font-size: 0.85rem;
    }
    .top__menu {
      display: none;
    }
    /* What is done to the whole sale, at its head; the header keeps what goes beyond it. */
    .sale-actions {
      padding-inline: 0.75rem;
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 0.25rem;
    }
    .top__title {
      margin: 0;
      font-size: 1.05rem;
    }
    .top__link {
      font-size: 0.875rem; /* as the small buttons next to it */
      font-weight: 500;
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      color: var(--p-button-text-secondary-color);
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
      background: var(--pos-counter);
    }
    .catalog,
    .cart {
      min-height: 0;
      display: flex;
      flex-direction: column;
    }
    /* Only the sale is a panel; its products lie on the counter. */
    .cart {
      gap: 0.5rem;
      overflow: hidden;
      background: var(--p-content-background);
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-border-radius-lg, 10px);
      padding-top: 0.5rem;
    }
    .cart > p-button {
      margin-top: -0.5rem; /* one block with the total */
      padding: 0.5rem 0.75rem 0.75rem;
    }
    /* The notice takes its room from the end of the catalog: the cards under the pointer do not move. */
    .body.has-notice {
      grid-template-rows: minmax(0, 1fr) auto;
    }
    .has-notice .cart {
      grid-row: 1 / -1;
      grid-column: 2;
    }
    .undo p-button {
      flex: none;
      white-space: nowrap;
    }
    .undo {
      flex: 1;
      padding-right: 1.25rem; /* the close button */
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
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
      min-height: 3.5rem;
      font-size: 1.2rem;
      font-weight: 700;
    }
    @media (max-height: 45rem) {
      :host ::ng-deep .pay {
        min-height: 2.75rem;
      }
    }
    /* On phones it stays clear of the tabs and of the pay button. */
    @media (max-width: 991px) {
      .pos-undo {
        inset: 4.5rem 0.5rem auto 0.5rem !important;
        width: auto;
      }
    }
    .notice p-button {
      display: inline-block;
      margin-left: 0.5rem;
    }
    .notice {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }
    .inline-link {
      margin-left: 0.5rem;
      color: var(--p-primary-color);
    }
    .tabs {
      display: none;
    }
    @media (min-width: 1600px) {
      .body {
        grid-template-columns: minmax(0, 1fr) 34rem;
      }
    }
    @media (max-width: 991px) {
      .sale-actions {
        display: none;
      }
      .body {
        grid-template-columns: minmax(0, 1fr);
        padding: 0.5rem;
        padding-bottom: 3.75rem;
      }
      .has-notice .cart {
        grid-area: auto;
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
        /* Halves, unless a long total needs more to stay on one line. */
        grid-template-columns: repeat(2, minmax(max-content, 1fr));
        background: var(--p-content-background);
        border-top: 1px solid var(--p-content-border-color);
        z-index: 5;
      }
      .tabs button {
        font: inherit;
        font-size: 0.9rem;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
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
      /* Its actions are in the menu, with their names. */
      .top__menu {
        display: block;
      }
      .top__link,
      :host ::ng-deep .top__btn {
        display: none;
      }
    }
    /* Short windows: the whole cart scrolls, and only charging stays in sight (the phone tab has the total). */
    @media (max-height: 37.5rem) and (max-width: 991px), (max-height: 28rem) {
      .body .cart {
        overflow-y: auto;
        scroll-padding-bottom: 5rem;
      }
      .cart app-cart {
        flex: 1 0 auto;
      }
      .cart > p-button {
        position: sticky;
        bottom: 0;
        z-index: 2;
      }
    }
    /* An open session goes without saying here: without one there is a notice instead of the till. */
    @media (max-width: 479px) {
      .top app-status-tag {
        display: none;
      }
      /* No room for both: who is selling says more than the name of the page, still there for screen readers. */
      .top .top__title {
        position: absolute;
        width: 1px;
        height: 1px;
        clip-path: inset(50%);
      }
    }
    /* Fingers, also on a touch monitor with a mouse: nothing under 44 px, in the page or its dialogs (inside it). */
    @media (any-pointer: coarse) {
      :host ::ng-deep :is(.p-button, .p-togglebutton) {
        min-width: 2.75rem;
        min-height: 2.75rem;
      }
      :host ::ng-deep :is(.p-inputtext, .p-select, .p-treeselect, .p-menu-item-link) {
        min-height: 2.75rem;
      }
      :host ::ng-deep :is(.p-select, .p-treeselect) {
        align-items: center;
      }
      .top__link {
        min-height: 2.75rem;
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
  private readonly lang = toSignal(this.i18n.selectTranslation());
  private readonly doc = inject(DOCUMENT);
  private readonly focusReturn = inject(FocusReturnService);
  private readonly overrides = inject(OverrideService);
  private readonly search = viewChild<ProductSearchComponent>('search');
  private readonly cart = viewChild(CartComponent);
  private readonly ticket = viewChild.required<ReceiptDialogComponent>('ticket');
  private readonly parkedSales = viewChild.required<ParkedSalesDialogComponent>('parkedSales');
  private readonly layawayTicket = viewChild.required<ReceiptDialogComponent>('layawayTicket');

  /** Key names are shown only where there is likely a keyboard. */
  protected readonly keyboard = hasFinePointer();
  protected readonly tab = signal<'catalog' | 'cart'>('catalog');
  protected readonly customerOpen = signal(false);
  protected readonly lineOpen = signal(false);
  protected readonly discountOpen = signal(false);
  protected readonly weightOpen = signal(false);
  protected readonly modifiersOpen = signal(false);
  protected readonly checkoutOpen = signal(false);
  protected readonly receiptOpen = signal(false);
  protected readonly shortcutsOpen = signal(false);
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
  private notFoundAt = 0;
  /** Codes of this sale that could not be added (offline, server error): they stay until retried or dismissed. */
  protected readonly notAdded = signal<{ codes: string[]; reason: string } | null>(null);
  protected readonly scanSound = signal(readScanSound());
  /** What a screen reader hears after a product goes in or its quantity changes. */
  protected readonly announcement = signal('');
  /** The question before discarding the sale is open. */
  private readonly confirming = signal(false);
  /** F12 pressed while a product was still being added: the checkout opens once the total is final. */
  private readonly payWanted = signal(false);
  /** The customer finder was opened from the checkout: choosing one goes back to it. */
  private payAfterCustomer = false;
  private errorBeforePay: unknown = null;
  /** The next sale being started by a scan over the receipt: later scans wait for it. */
  private advancing: Promise<void> | null = null;
  protected readonly autoPrint = signal(false);
  /** Told by a receipt of this visit; before one, the name remembered from earlier receipts is shown. */
  protected readonly registerName = signal<string | null>(null);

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
  protected readonly parkedLabel = computed(() => {
    this.lang();
    const count = this.parkedSales().count();
    return count
      ? this.i18n.translate('pos.parked.openCount', { count })
      : this.i18n.translate('pos.parked.open');
  });
  /** Who is selling and on which register: the sales and the cash of the session go to them. */
  protected readonly who = computed(() => {
    const register = this.registerName() ?? readRegisterName(this.cash.registerId());
    return [register, this.auth.user()?.full_name].filter(Boolean).join(' · ');
  });
  /** The header on narrow screens: the same actions, named. */
  protected readonly menuItems = computed<MenuItem[]>(() => {
    this.lang();
    const t = (key: string) => this.i18n.translate(key);
    const item = (id: string, label: string, icon: string, run: () => void, disabled = false) => ({
      automationId: `pos-menu-${id}`,
      label: t(label),
      icon: `pi ${icon}`,
      disabled,
      command: run,
    });
    const items: MenuItem[] = [];
    if (this.cash.canSell()) {
      if (!this.unboundSession() && !this.cash.takenByOther())
        items.push(
          item(
            'split',
            'pos.split.open',
            'pi-clone',
            () => this.splitOpen.set(true),
            !this.canSplit(),
          ),
          item('park', 'pos.park.open', 'pi-pause', () => this.parkOpen.set(true), !this.canPark()),
          {
            ...item('parked', 'pos.parked.open', 'pi-list', () => this.parkedOpen.set(true)),
            // Next to "Dejar en espera": the short name of the header would read like the same action.
            label:
              t('pos.parked.title') +
              (this.parkedSales().count() ? ` (${this.parkedSales().count()})` : ''),
          },
          item('layaways', 'pos.layaways.open', 'pi-bookmark', () => this.layawaysOpen.set(true)),
        );
      items.push(
        item('discard', 'pos.discard', 'pi-times', () => void this.discard(), !this.canDiscard()),
        { separator: true },
      );
    }
    items.push({
      automationId: 'pos-menu-cash',
      label: t('nav.cash'),
      icon: 'pi pi-wallet',
      routerLink: '/cash',
    });
    if (!this.keyboard && this.cash.canSell())
      items.push(
        item(
          'sound',
          this.scanSound() ? 'pos.scan.soundOff' : 'pos.scan.soundOn',
          this.scanSound() ? 'pi-volume-off' : 'pi-volume-up',
          () => this.setScanSound(!this.scanSound()),
        ),
      );
    if (this.keyboard && this.cash.canSell())
      items.push(
        item('shortcuts', 'pos.shortcuts.title', 'pi-question-circle', () =>
          this.shortcutsOpen.set(true),
        ),
      );
    if (this.auth.hasPermission('reports.dashboard.read'))
      items.push({ label: t('nav.dashboard'), icon: 'pi pi-home', routerLink: '/dashboard' });
    return items;
  });
  private readonly receiptShown = computed(() => this.receiptOpen() || this.layawayReceiptOpen());
  /** A dialog that takes the keyboard for itself (the receipt does not: the next scan starts the next sale). */
  private readonly inputDialogOpen = computed(
    () =>
      this.confirming() ||
      this.customerOpen() ||
      this.lineOpen() ||
      this.discountOpen() ||
      this.weightOpen() ||
      this.modifiersOpen() ||
      this.checkoutOpen() ||
      this.shortcutsOpen() ||
      this.parkOpen() ||
      this.parkedOpen() ||
      this.splitOpen() ||
      this.layawaysOpen() ||
      this.layawayPayOpen() ||
      this.layawayCancelOpen(),
  );
  private readonly dialogOpen = computed(() => this.inputDialogOpen() || this.receiptShown());
  private readonly scannerMode = computed<ScannerMode>(() =>
    !this.cash.canSell() || this.overrides.prompt()
      ? 'off'
      : this.inputDialogOpen()
        ? 'guard'
        : 'on',
  );

  constructor() {
    this.scanner.scans$.pipe(takeUntilDestroyed()).subscribe((code) => void this.onScan(code));
    this.scanner.rejected$
      .pipe(takeUntilDestroyed())
      .subscribe((code) => this.warnScan('pos.scan.dialogOpen', code));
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
      this.scanner.mode = this.scannerMode();
    });
    effect(() => {
      // A product went in: an old notice about an unknown code is over. A recent one stays, or a run of quick scans
      // would hide that one of them was not added.
      const added = this.store.lastAdded();
      if (!added) return;
      untracked(() => {
        this.announce(added.lineId);
        if (Date.now() - this.notFoundAt > NOTICE_MIN_MS) this.notFound.set(null);
      });
    });
    let onScreen: string | null = null;
    effect(() => {
      // The codes that failed and the line that can be put back belong to their sale, not to the one that takes its place.
      const id = this.store.sale()?.id ?? null;
      if (onScreen && id !== onScreen)
        untracked(() => {
          this.notAdded.set(null);
          this.toast.clear('pos-undo');
        });
      onScreen = id;
    });
    this.focusReturn.fallback = () => this.rest();
    effect(() => {
      // The control just used may be gone or disabled now (a removed line, the pay button of an empty cart).
      if (this.search() && !this.store.busy() && !this.dialogOpen()) setTimeout(() => this.rest());
    });
    effect(() => {
      if (!this.payWanted() || this.store.busy()) return;
      // After the outcome of the last add was handled (`stopPay`).
      setTimeout(() => {
        if (!this.payWanted() || this.store.busy()) return;
        this.payWanted.set(false);
        const error = this.store.lastError();
        if (!(error && error !== this.errorBeforePay) && !this.dialogOpen()) this.pay();
      });
    });
  }

  async ngOnInit(): Promise<void> {
    this.scanner.start();
    await this.cash.refresh();
    if (this.cash.canSell()) await this.store.restore();
    void this.findRegisterName();
  }

  /** A browser that has shown no receipt of its register yet takes the name from the last sale of that register. */
  private async findRegisterName(): Promise<void> {
    const id = this.cash.registerId();
    if (!id || readRegisterName(id)) return;
    try {
      const page = await firstValueFrom(
        this.sales.search({ status: 'COMPLETED', register_id: id, limit: 1 }),
      );
      const name =
        page.data[0] && (await firstValueFrom(this.sales.receipt(page.data[0].id))).register_name;
      if (!name || this.registerName()) return;
      writeRegisterName(id, name);
      this.registerName.set(name);
    } catch {
      /* only the cashier is shown, as before */
    }
  }

  ngOnDestroy(): void {
    this.focusReturn.fallback = null;
    this.scanner.stop();
  }

  /** Focus lost to the page goes to the search box, where the next product, + and - are typed. */
  private rest(): void {
    const { activeElement, body } = this.doc;
    if (activeElement && activeElement !== body) return;
    if (this.dialogOpen() || this.doc.querySelector('.p-dialog-mask')) return;
    this.toSearch();
  }

  private toSearch(): void {
    if (hasFinePointer()) this.search()?.focus();
  }

  private announce(lineId: string): void {
    const sale = this.store.sale();
    const line = sale?.lines.find((l) => l.id === lineId);
    if (!sale || !line) return;
    this.announcement.set(
      this.i18n.translate('pos.cart.announce', {
        name: line.name,
        quantity: Number(line.quantity),
        total: this.saleTotal(),
      }),
    );
  }

  private saleTotal(): string {
    const s = this.store.sale();
    return s
      ? formatMoney(s.total, s.currency, this.business.minorUnits(), this.business.locale())
      : '';
  }

  // ---- actions -----------------------------------------------------------------------------------------------------

  /** This user took the released session: bring back the sale it left on the till. */
  protected async onSessionTaken(): Promise<void> {
    if (this.cash.canSell()) await this.store.restore();
  }

  /** Signs out and opens the PIN screen, so the next session is bound to this terminal. */
  protected signInHere(): Promise<void> {
    return this.session.switchCashier();
  }

  protected async onScan(code: string): Promise<void> {
    if (!this.cash.canSell() || this.unboundSession()) return;
    if (this.receiptShown() && !this.leaveReceipt()) {
      this.warnScan('pos.scan.receiptOpen', code);
      return;
    }
    if (this.advancing) await this.advancing;
    this.onScanResult(await this.store.addCode(code));
  }

  /** A code typed by hand takes the way of a scanned one. It stays in the box when it is unknown, to correct a digit. */
  protected async onTypedCode(code: string): Promise<void> {
    const r = await this.store.addCode(code);
    this.onScanResult(r);
    if (r.kind !== 'notFound') this.search()?.clear();
    if (r.kind === 'ambiguous') this.search()?.searchFor(code);
    this.toSearch();
  }

  /**
   * The next customer's first product was scanned with the receipt still open: it closes and the next sale starts. Not
   * while its ticket is being printed or failed to print, nor when the next bill of a split comes up instead.
   */
  private leaveReceipt(): boolean {
    if (this.receiptOpen()) {
      if (!this.ticket().settled() || this.store.splitPending()) return false;
      this.advancing = this.newSale().finally(() => (this.advancing = null));
      return true;
    }
    if (!this.layawayTicket().settled()) return false;
    this.layawayReceiptOpen.set(false);
    return true;
  }

  protected async retryScans(): Promise<void> {
    const codes = this.notAdded()?.codes ?? [];
    this.notAdded.set(null);
    for (const code of codes) await this.onScan(code);
    this.toSearch();
  }

  protected setScanSound(on: boolean): void {
    this.scanSound.set(on);
    writeScanSound(on);
  }

  private warnScan(key: string, code: string): void {
    playScanError();
    this.toast.clear('pos-scan');
    this.toast.add({
      key: 'pos-scan',
      severity: 'warn',
      summary: this.i18n.translate(key, { code }),
      life: 6000,
    });
  }

  private onScanResult(r: ScanResult): void {
    if (r.kind !== 'added') this.payWanted.set(false); // what is in the cart is not all the customer is buying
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
        this.notFoundAt = Date.now();
        playScanError();
        break;
      case 'failed': {
        playScanError();
        const { code, reason } = r;
        if (code)
          this.notAdded.update((f) => ({
            codes: [...(f?.codes ?? []), code],
            reason: reason ?? '',
          }));
        break;
      }
      case 'ambiguous':
        playScanError();
        this.search()?.searchFor(r.code);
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
    this.toSearch();
  }

  protected async onWeight(e: { variant: PosVariant; quantity: string }): Promise<void> {
    if (hasModifiers(e.variant.modifier_groups)) {
      this.askModifiers(e.variant, { quantity: e.quantity });
      return;
    }
    await this.store.addVariant(e.variant, e.quantity);
    this.toSearch();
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
    this.toSearch();
  }

  protected showCart(): void {
    this.tab.set('cart');
    this.cart()?.reveal();
  }

  /** + or - on a line. A measured weight is not stepped: its editor opens to type the new one. */
  protected onStep(line: SaleLine, dir: 1 | -1): void {
    const quantity = stepQuantity(line, dir);
    if (quantity === null) this.openLine(line);
    else if (Number(quantity) > 0 || this.store.busy()) void this.store.stepLine(line, dir);
    else void this.onRemove(line);
  }

  /** Takes a line off at once and offers to put it back, instead of asking before each removal. */
  protected async onRemove(line: SaleLine): Promise<void> {
    const modifiers = groupModifierLines(this.store.lines()).modifiers.get(line.id) ?? [];
    const same = this.store.onScreen();
    if (!(await this.store.removeLine(line))) return;
    this.toast.clear('pos-undo');
    this.toast.add({
      key: 'pos-undo',
      severity: 'secondary',
      summary: this.i18n.translate('pos.cart.removed', { name: line.name }),
      life: 8000,
      data: canRestoreLine(line)
        ? () => {
            this.toast.clear('pos-undo');
            void this.store.restoreLine(line, modifiers, same);
          }
        : null,
    });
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
    if (this.store.busy()) {
      this.errorBeforePay = this.store.lastError();
      this.payWanted.set(true);
      return;
    }
    if (!this.canPay()) return;
    this.checkoutOpen.set(true);
  }

  /** The charge was refused because of this line (no stock): back to the cart, with the line selected. */
  protected showLineFromCheckout(lineId: string): void {
    this.checkoutOpen.set(false);
    this.store.selectedLineId.set(lineId);
    this.showCart();
  }

  protected onCustomerVisible(open: boolean): void {
    this.customerOpen.set(open);
    if (!open) this.payAfterCustomer = false;
  }

  protected onCustomer(c: PendingCustomer | null): void {
    void this.store.setCustomer(c);
    if (c && this.payAfterCustomer) this.pay(); // once the customer is on the sale
  }

  /** A layaway needs a customer: the finder opens, and the checkout again once one is chosen. */
  protected chooseCustomerFromCheckout(): void {
    this.checkoutOpen.set(false);
    this.payAfterCustomer = true;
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

  /** The next customer; or the next bill of a split, whose button says it is charged: its checkout opens. */
  protected async newSale(): Promise<void> {
    const split = this.store.splitInfo();
    this.receiptOpen.set(false);
    this.search()?.clear();
    this.tab.set('catalog');
    await this.store.newSale();
    if (split && split.part < split.total && this.store.splitInfo()) this.pay();
    else this.toSearch();
  }

  protected async discard(): Promise<void> {
    this.confirming.set(true);
    const ok = await this.confirm
      .ask({
        header: this.i18n.translate('pos.discardTitle'),
        message: this.store.lines().length
          ? this.i18n.translate('pos.discardConfirm', { total: this.saleTotal() })
          : this.i18n.translate('pos.discardEmpty'),
        acceptLabel: this.i18n.translate('pos.discardTitle'),
        rejectLabel: this.i18n.translate('pos.discardKeep'),
        focusReject: true,
        danger: true,
      })
      .finally(() => this.confirming.set(false));
    if (ok) await this.store.discard();
  }

  // ---- keyboard ----------------------------------------------------------------------------------------------------

  @HostListener('document:keydown', ['$event'])
  protected onKey(e: KeyboardEvent): void {
    if (!this.cash.canSell() || this.dialogOpen() || e.ctrlKey || e.metaKey) return;
    if (e.altKey) {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      this.store.moveSelection(e.key === 'ArrowUp' ? -1 : 1);
      this.cart()?.reveal();
      return;
    }
    switch (e.key) {
      case 'F2':
        e.preventDefault();
        this.tab.set('catalog');
        setTimeout(() => {
          if (!this.dialogOpen()) this.search()?.focus(); // F12 right after F2: the focus is the checkout's
        });
        return;
      case 'F4':
        e.preventDefault();
        this.customerOpen.set(true);
        return;
      case 'F6':
        e.preventDefault();
        if (this.canPark()) this.parkOpen.set(true);
        return;
      case 'F7':
        e.preventDefault();
        this.parkedOpen.set(true);
        return;
      case 'Delete': {
        if (isTyping(e.target) && (!this.search()?.idle() || this.search()?.typed())) return;
        const line = this.store.selectedLine();
        if (!line || e.repeat || this.store.busy()) return;
        e.preventDefault();
        void this.onRemove(line);
        return;
      }
      case '*': {
        // `12*` sets twelve; `*` alone opens the editor of the line.
        const line = this.store.selectedLine();
        const typed = this.search()?.typed() ?? '';
        const inSearch = this.search()?.focused() ?? false;
        if (!line || (isTyping(e.target) && !inSearch)) return;
        if (typed && quantityProblem(typed, line.sell_by)) return;
        e.preventDefault();
        this.scanner.shortcut(() => {
          if (this.dialogOpen()) return;
          if (!typed) this.openLine(line);
          else {
            this.search()?.clear();
            void this.store.setQuantity(line, typed);
          }
        });
        return;
      }
      case 'F8':
        e.preventDefault();
        this.openDocDiscount();
        return;
      case 'F9':
      case 'F12':
        e.preventDefault();
        this.pay();
        return;
      case '?':
        if (isTyping(e.target) && !this.search()?.idle()) return;
        e.preventDefault();
        // Not if it is a character of a scanned code.
        this.scanner.shortcut(() => {
          if (!this.dialogOpen()) this.shortcutsOpen.set(true);
        });
        return;
      case '+':
      case '-': {
        if (isTyping(e.target)) {
          if (!this.search()?.idle() || !this.store.lines().length) return;
          e.preventDefault(); // it is not typed into the search box
        }
        const dir = e.key === '+' ? 1 : -1;
        const held = e.repeat;
        // Read when it runs: not at all if the key belongs to a scanned code.
        this.scanner.shortcut(() => {
          const line = this.store.selectedLine();
          if (this.dialogOpen()) return;
          if (!line) {
            // The selected line was removed: the first press shows which one the next will change.
            if (held) return;
            this.store.selectLast();
            this.cart()?.reveal();
            return;
          }
          if (held && dir < 0 && Number(line.quantity) <= 1) return; // a held key never removes lines
          this.onStep(line, dir);
        });
        return;
      }
      default:
        return;
    }
  }
}

/** How long the notice of an unknown code stays at least, whatever is added after it. */
const NOTICE_MIN_MS = 4000;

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
