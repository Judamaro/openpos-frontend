// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { ReceiptComponent } from '@shared/sales/receipt/receipt.component';
import { ReceiptPrinter } from '@shared/sales/receipt/receipt-printer';
import { ReceiptDocument } from '@shared/sales/sale.models';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';

/** TIC-03: the copy returned by `POST /sales/{id}/reprint` (COPIA / ANULADA banners), printed with `window.print()`. */
@Component({
  selector: 'app-reprint-dialog',
  imports: [TranslocoPipe, ButtonModule, DialogModule, ReceiptComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [header]="'salesHistory.reprint.title' | transloco"
      [style]="{ width: '26rem' }"
      [breakpoints]="breakpoints"
      data-testid="reprint-dialog"
    >
      @if (receipt(); as r) {
        <div #paper class="paper"><app-receipt [receipt]="r" /></div>
      }
      <ng-template #footer>
        <div class="actions">
          <p-button
            type="button"
            severity="secondary"
            [text]="true"
            [label]="'common.close' | transloco"
            (onClick)="visible.set(false)"
          />
          <p-button
            type="button"
            icon="pi pi-print"
            [label]="'pos.receipt.print' | transloco"
            [loading]="printing()"
            data-testid="reprint-print"
            (onClick)="print()"
          />
        </div>
      </ng-template>
    </p-dialog>
  `,
  styles: `
    .paper {
      background: #fff;
      border: 1px solid var(--p-content-border-color);
      overflow-x: auto;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class ReprintDialogComponent {
  private readonly printer = inject(ReceiptPrinter);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);
  private readonly paper = viewChild<ElementRef<HTMLElement>>('paper');

  readonly visible = model(false);
  readonly receipt = input<ReceiptDocument | null>(null);

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly printing = signal(false);
  private readonly width = computed(() => this.receipt()?.template?.paper_width ?? 80);

  protected async print(): Promise<void> {
    const el = this.paper()?.nativeElement.querySelector<HTMLElement>('.rcpt');
    const r = this.receipt();
    if (!el || !r || this.printing()) return;
    this.printing.set(true);
    const outcome = await this.printer.printInBrowser(r.sale_id, el, this.width());
    this.printing.set(false);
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
