// SPDX-License-Identifier: AGPL-3.0-or-later
import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SalesApi } from '../sales.api';

const ROOT_ID = 'receipt-print-root';
const STYLE_ID = 'receipt-print-style';

/**
 * Prints a rendered `<app-receipt>` with `window.print()` and reports the outcome (`POST /sales/{id}/print-status`).
 * The receipt is cloned into a body-level root; the print stylesheet hides everything else and sets `@page` to the
 * paper width, so the browser dialog prints only the ticket.
 */
@Injectable({ providedIn: 'root' })
export class ReceiptPrinter {
  private readonly doc = inject(DOCUMENT);
  private readonly sales = inject(SalesApi);

  /** Prints and reports `PRINTED` or `FAILED`. Resolves true when the browser printed without error. */
  async print(saleId: string, receiptEl: HTMLElement, paperWidthMm = 80): Promise<boolean> {
    let error: string | null = null;
    try {
      this.mount(receiptEl, paperWidthMm);
      this.doc.defaultView?.print();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      this.unmount();
    }
    try {
      await firstValueFrom(
        this.sales.printStatus(
          saleId,
          error ? { status: 'FAILED', error: error.slice(0, 200) } : { status: 'PRINTED' },
        ),
      );
    } catch {
      /* reporting is best effort: the sale is already completed */
    }
    return error === null;
  }

  private mount(receiptEl: HTMLElement, paperWidthMm: number): void {
    const root = this.doc.createElement('div');
    root.id = ROOT_ID;
    root.appendChild(receiptEl.cloneNode(true));
    this.doc.body.appendChild(root);
    this.doc.body.classList.add('printing-receipt');
    let style = this.doc.getElementById(STYLE_ID);
    if (!style) {
      style = this.doc.createElement('style');
      style.id = STYLE_ID;
      this.doc.head.appendChild(style);
    }
    style.textContent = `
      @page { size: ${paperWidthMm}mm auto; margin: 0; }
      @media screen { #${ROOT_ID} { display: none; } }
      @media print {
        body.printing-receipt > *:not(#${ROOT_ID}) { display: none !important; }
        body.printing-receipt #${ROOT_ID} { display: block; }
        body.printing-receipt .rcpt { width: ${paperWidthMm}mm; margin: 0; }
      }`;
  }

  private unmount(): void {
    this.doc.getElementById(ROOT_ID)?.remove();
    this.doc.body.classList.remove('printing-receipt');
  }
}
