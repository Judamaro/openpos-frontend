// SPDX-License-Identifier: AGPL-3.0-or-later
import { DOCUMENT } from '@angular/common';
import { Injectable, computed, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { Observable, firstValueFrom } from 'rxjs';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import {
  DirectPrintError,
  DirectPrinter,
  LocalPrinterConfig,
} from '@shared/printing/direct-printer';
import { SalesApi } from '../sales.api';

const ROOT_ID = 'receipt-print-root';
const STYLE_ID = 'receipt-print-style';

/** The result of a print: `detail` is a translated reason shown under the generic "could not print" toast. */
export type PrintOutcome = { ok: true } | { ok: false; detail: string | null };

/**
 * Prints a ticket and reports the outcome (`POST /sales/{id}/print-status`).
 *
 * - **Direct** (this browser has a printer in `DirectPrinter`): the backend renders the ticket as ESC/POS for that
 *   printer and the bytes go to the device over WebUSB / Web Serial.
 * - **Browser**: the rendered `<app-receipt>` is cloned into a body-level root; the print stylesheet hides everything
 *   else and sets `@page` to the paper width, so `window.print()` prints only the ticket.
 */
@Injectable({ providedIn: 'root' })
export class ReceiptPrinter {
  private readonly doc = inject(DOCUMENT);
  private readonly sales = inject(SalesApi);
  private readonly direct = inject(DirectPrinter);
  private readonly i18n = inject(TranslocoService);

  /**
   * True when tickets go straight to a thermal printer instead of the browser dialog: a printer is linked and this
   * browser can drive its connection (otherwise, e.g. in Firefox, tickets fall back to the browser dialog).
   */
  readonly isDirect = computed(() => {
    const c = this.direct.config();
    return !!c && this.direct.supports(c.connection);
  });

  /** Prints the original ticket: direct when configured, otherwise the rendered element through the browser. */
  async print(
    saleId: string,
    receiptEl: HTMLElement | null,
    paperWidthMm = 80,
  ): Promise<PrintOutcome> {
    const config = this.direct.config();
    if (config && this.isDirect()) {
      return this.printDirect(saleId, config, this.sales.receiptEscPos(saleId, config.printer_id));
    }
    return receiptEl
      ? this.printInBrowser(saleId, receiptEl, paperWidthMm)
      : { ok: false, detail: null };
  }

  /** Prints the rendered element with `window.print()` (also used for a copy already fetched as JSON). */
  async printInBrowser(
    saleId: string,
    receiptEl: HTMLElement,
    paperWidthMm = 80,
  ): Promise<PrintOutcome> {
    let error: string | null = null;
    try {
      this.mount(receiptEl, paperWidthMm);
      this.doc.defaultView?.print();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      this.unmount();
    }
    await this.report(saleId, error);
    return error === null ? { ok: true } : { ok: false, detail: error };
  }

  /**
   * Reprints a copy straight to the configured printer (`POST /sales/{id}/reprint?format=escpos`). The server counts
   * the reprint when it renders it, so a failure here may still count; a network failure before the bytes arrive
   * does not.
   */
  async printCopyDirect(saleId: string): Promise<PrintOutcome> {
    const config = this.direct.config();
    if (!config)
      return { ok: false, detail: this.i18n.translate('printing.direct.errors.notConfigured') };
    return this.printDirect(saleId, config, this.sales.reprintEscPos(saleId, config.printer_id));
  }

  /** `config` is read once by the caller, so the rendering, the device and the report name the same printer. */
  private async printDirect(
    saleId: string,
    config: LocalPrinterConfig,
    bytes$: Observable<Uint8Array>,
  ): Promise<PrintOutcome> {
    let bytes: Uint8Array;
    try {
      bytes = await firstValueFrom(bytes$);
    } catch (e) {
      // The server refused to render (permission, template, printer): nothing reached the device.
      return { ok: false, detail: apiErrorMessage(this.i18n, e) };
    }
    let error: string | null = null;
    try {
      await this.direct.send(bytes, config);
    } catch (e) {
      error =
        e instanceof DirectPrintError
          ? this.i18n.translate(`printing.direct.errors.${e.code}`, { detail: e.message })
          : String(e);
    }
    await this.report(saleId, error, config.printer_id);
    return error === null ? { ok: true } : { ok: false, detail: error };
  }

  private async report(saleId: string, error: string | null, printerId?: string): Promise<void> {
    try {
      await firstValueFrom(
        this.sales.printStatus(saleId, {
          ...(error ? { status: 'FAILED', error: error.slice(0, 200) } : { status: 'PRINTED' }),
          ...(printerId ? { printer_id: printerId } : {}),
        }),
      );
    } catch {
      /* reporting is best effort: the sale is already completed */
    }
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
