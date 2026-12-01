// SPDX-License-Identifier: AGPL-3.0-or-later
import { DOCUMENT } from '@angular/common';
import { Injectable, OnDestroy, inject } from '@angular/core';
import { Subject } from 'rxjs';
import { DEFAULT_SCANNER_CONFIG, ScannerConfig, ScannerDetector } from '../data/scanner-detector';

/**
 * Listens to the keyboard of the whole document (focus does not have to be in an input) and emits the codes typed
 * by a barcode scanner: a fast burst ended by Enter. When the burst landed in a text field, the scanned text is
 * removed from it so the search box does not keep the code. Disabled while a dialog is open.
 */
@Injectable()
export class ScannerService implements OnDestroy {
  private readonly doc = inject(DOCUMENT);
  private detector = new ScannerDetector(DEFAULT_SCANNER_CONFIG);
  private listening = false;

  /** Emits each scanned code. */
  readonly scans$ = new Subject<string>();
  /** When false keys are ignored (a modal dialog is open). */
  enabled = true;

  private readonly onKeydown = (e: KeyboardEvent): void => {
    if (!this.enabled || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
    const code = this.detector.feed(e.key, e.timeStamp);
    if (!code) return;
    e.preventDefault();
    e.stopPropagation();
    this.stripFromField(code);
    this.scans$.next(code);
  };

  configure(config: Partial<ScannerConfig>): void {
    this.detector = new ScannerDetector({ ...DEFAULT_SCANNER_CONFIG, ...config });
  }

  start(): void {
    if (this.listening) return;
    this.listening = true;
    this.doc.addEventListener('keydown', this.onKeydown, true);
  }

  stop(): void {
    if (!this.listening) return;
    this.listening = false;
    this.doc.removeEventListener('keydown', this.onKeydown, true);
    this.detector.reset();
  }

  ngOnDestroy(): void {
    this.stop();
    this.scans$.complete();
  }

  private stripFromField(code: string): void {
    const el = this.doc.activeElement;
    if (
      (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) &&
      el.value.endsWith(code)
    ) {
      el.value = el.value.slice(0, -code.length);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
}
