// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { MessageModule } from 'primeng/message';
import { firstValueFrom } from 'rxjs';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { ReceiptDocument, Sale } from '@shared/sales/sale.models';
import { ReceiptComponent } from '@shared/sales/receipt/receipt.component';
import { PrintOutcome, ReceiptPrinter } from '@shared/sales/receipt/receipt-printer';
import { SalesApi } from '@shared/sales/sales.api';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { isZero } from '@shared/util/decimal';
import { writeRegisterName } from '../data/register-name';

/**
 * TIC-01: the completed sale's ticket on screen, `window.print()` + print-status, and "Nueva venta". Also the receipt of
 * a layaway (PAG-03): its deposit or a later payment, with what is left to pay.
 */
@Component({
  selector: 'app-receipt-dialog',
  imports: [TranslocoPipe, ButtonModule, DialogModule, MessageModule, MoneyPipe, ReceiptComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [closable]="false"
      [closeOnEscape]="false"
      [focusOnShow]="false"
      (onShow)="focusButton('done')"
      [header]="title() | transloco: part()"
      [style]="{ width: '26rem' }"
      [breakpoints]="breakpoints"
      data-testid="receipt-dialog"
    >
      @if (sale(); as s) {
        @if (!isZero(s.change_total)) {
          <div class="change" data-testid="receipt-change-big">
            {{ 'pos.checkout.change' | transloco }} <strong>{{ s.change_total | money }}</strong>
          </div>
        }
      }
      @if (error(); as e) {
        <p-message severity="error" data-testid="receipt-error">{{ e }}</p-message>
      }
      @if (receipt(); as r) {
        <!-- Takes the focus so that a ticket longer than the screen is read with the arrow keys. -->
        <div
          #paper
          class="paper"
          tabindex="0"
          role="region"
          [attr.aria-label]="'pos.receipt.ticket' | transloco"
        >
          <app-receipt [receipt]="r" />
        </div>
      } @else if (!error()) {
        <p>{{ 'common.loading' | transloco }}</p>
      }
      <ng-template #footer>
        <div #footerActions class="actions">
          @if (directFailed()) {
            <p-button
              type="button"
              icon="pi pi-desktop"
              severity="secondary"
              [text]="true"
              [label]="'pos.receipt.printInBrowser' | transloco"
              [disabled]="!receipt() || printing()"
              data-testid="receipt-print-browser"
              (onClick)="printInBrowser()"
            />
          }
          <p-button
            type="button"
            icon="pi pi-print"
            severity="secondary"
            [outlined]="true"
            [label]="'pos.receipt.print' | transloco"
            [disabled]="!receipt()"
            [loading]="printing()"
            data-testid="receipt-print"
            data-focus="print"
            (onClick)="print()"
          />
          <p-button
            type="button"
            [icon]="nextPart() ? 'pi pi-arrow-right' : doneIcon()"
            [label]="
              nextPart()
                ? ('pos.receipt.nextPart' | transloco: { part: nextPart() })
                : (doneLabel() | transloco)
            "
            [loading]="leaving()"
            data-testid="receipt-new-sale"
            data-focus="done"
            (keydown.enter)="onEnter($event)"
            (onClick)="leave()"
          />
        </div>
      </ng-template>
    </p-dialog>
  `,
  styles: `
    .change {
      text-align: center;
      font-size: 1.1rem;
      margin-bottom: 0.5rem;
    }
    .change strong {
      display: block;
      font-size: 3rem;
      line-height: 1.1;
      font-variant-numeric: tabular-nums;
      color: var(--p-primary-color);
    }
    .paper {
      background: #fff;
      border: 1px solid var(--p-content-border-color);
      overflow-x: auto;
    }
    .paper:focus-visible {
      outline: 2px solid var(--p-primary-color);
      outline-offset: -2px;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class ReceiptDialogComponent {
  private readonly sales = inject(SalesApi);
  private readonly printer = inject(ReceiptPrinter);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);
  private readonly paper = viewChild<ElementRef<HTMLElement>>('paper');

  readonly visible = model(false);
  readonly sale = input<Sale | null>(null);
  /** Print as soon as the ticket is rendered (the cashier ticked "Imprimir ticket"). */
  readonly autoPrint = input(false);
  /** The action that closes the dialog: "Nueva venta" at the till, "Cerrar" for a layaway paid from its list. */
  readonly doneLabel = input('pos.receipt.newSale');
  readonly doneIcon = input('pi pi-plus');
  /** The sale is a bill of a split (POS-05): which one, and of how many. */
  readonly split = input<{ part: number; total: number } | null>(null);
  readonly newSale = output<void>();
  readonly registerName = output<string>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly receipt = signal<ReceiptDocument | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly printing = signal(false);
  /** The direct printer failed: offer the browser dialog so the ticket can still be printed. */
  protected readonly directFailed = signal(false);
  protected readonly isZero = isZero;
  /** The receipt of a deposit or of a payment that leaves a balance is not a completed sale. */
  protected readonly title = computed(() => {
    if (this.sale()?.status === 'PARTIALLY_PAID') return 'pos.receipt.layawayTitle';
    return this.split() ? 'pos.receipt.partTitle' : 'pos.receipt.title';
  });
  protected readonly part = computed(() => this.split() ?? {});
  /** The bill that comes up when this receipt closes; null after the last one. */
  protected readonly nextPart = computed(() => {
    const s = this.split();
    return s && s.part < s.total ? s.part + 1 : null;
  });
  /** The ticket asked for with the sale has not been printed yet. */
  private readonly printPending = signal(false);
  /** Whether the cashier may move on without losing a ticket: nothing is being printed nor failed to print. */
  readonly settled = computed(
    () => !this.printPending() && !this.printing() && !this.directFailed() && !this.printFailed(),
  );
  private readonly printFailed = signal(false);
  /** The cashier is done, but the ticket asked for is still on its way to the printer: the dialog closes after it. */
  protected readonly leaving = signal(false);
  private readonly footerActions = viewChild<ElementRef<HTMLElement>>('footerActions');
  private request = 0;
  private readonly width = computed(() => this.receipt()?.template?.paper_width ?? 80);

  constructor() {
    effect(() => {
      const s = this.sale();
      if (!this.visible() || !s) return;
      untracked(() => void this.load(s));
    });
  }

  /** A late answer for a sale that is no longer shown (closed, then another one opened) is discarded. */
  private async load(s: Sale): Promise<void> {
    const req = ++this.request;
    const current = () => req === this.request && this.visible() && this.sale()?.id === s.id;
    this.receipt.set(null);
    this.error.set(null);
    this.directFailed.set(false);
    this.printFailed.set(false);
    this.leaving.set(false);
    this.printPending.set(this.autoPrint());
    try {
      const doc = await firstValueFrom(this.sales.receipt(s.id));
      if (!current()) return;
      this.receipt.set(doc);
      this.rememberRegister(doc);
      if (this.autoPrint()) setTimeout(() => current() && void this.print(), 150);
    } catch (e) {
      if (!current()) return;
      this.error.set(apiErrorMessage(this.i18n, e));
      this.printFailed.set(this.printPending());
      this.printPending.set(false);
      this.leaving.set(false);
    }
  }

  /** Enter goes on to the next customer; after a failed print, it tries again. */
  protected focusButton(which: 'done' | 'print'): void {
    this.footerActions()
      ?.nativeElement.querySelector<HTMLElement>(`[data-focus="${which}"] button`)
      ?.focus();
  }

  /** Enter still held down from confirming the payment must not skip the change to give back. */
  protected onEnter(e: Event): void {
    if ((e as KeyboardEvent).repeat) e.preventDefault();
  }

  protected leave(): void {
    if (this.printPending()) this.leaving.set(true);
    else this.newSale.emit();
  }

  private rememberRegister(r: ReceiptDocument): void {
    const s = this.sale();
    if (!s || !r.register_name || r.sale_id !== s.id) return;
    writeRegisterName(s.register_id, r.register_name);
    this.registerName.emit(r.register_name);
  }

  protected async print(): Promise<void> {
    const el = this.paper()?.nativeElement.querySelector<HTMLElement>('.rcpt');
    const s = this.sale();
    if (!el || !s || this.printing() || this.receipt()?.sale_id !== s.id) return;
    this.printing.set(true);
    const outcome = await this.printer.print(s.id, el, this.width());
    this.printing.set(false);
    this.report(outcome);
  }

  protected async printInBrowser(): Promise<void> {
    const el = this.paper()?.nativeElement.querySelector<HTMLElement>('.rcpt');
    const s = this.sale();
    if (!el || !s || this.printing() || this.receipt()?.sale_id !== s.id) return;
    this.printing.set(true);
    const outcome = await this.printer.printInBrowser(s.id, el, this.width());
    this.printing.set(false);
    if (outcome.ok) this.directFailed.set(false);
    this.report(outcome);
  }

  private report(outcome: PrintOutcome): void {
    this.printPending.set(false);
    this.printFailed.set(!outcome.ok);
    const leaving = this.leaving();
    this.leaving.set(false);
    if (!outcome.ok) setTimeout(() => this.focusButton('print'));
    else if (leaving) this.newSale.emit();
    if (!outcome.ok && this.printer.isDirect()) this.directFailed.set(true);
    if (!outcome.ok) {
      this.toast.add({
        severity: 'error',
        summary: this.i18n.translate('pos.receipt.printFailed'),
        detail: outcome.detail ?? undefined,
        life: 6000,
      });
    }
  }
}
