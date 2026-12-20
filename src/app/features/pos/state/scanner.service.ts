// SPDX-License-Identifier: AGPL-3.0-or-later
import { DOCUMENT } from '@angular/common';
import { Injectable, OnDestroy, inject } from '@angular/core';
import { Subject } from 'rxjs';
import { DEFAULT_SCANNER_CONFIG, ScannerConfig, ScannerDetector } from '../data/scanner-detector';

/**
 * - `on`: scans are emitted.
 * - `guard`: a dialog is open. The Enter of a scan never submits it nor presses its focused button; a numeric field gets
 *   back what it held, while a text field of the dialog (customer search, reference) keeps the scanned text.
 * - `off`: keys are ignored (no open cash session, or a supervisor is identifying).
 */
export type ScannerMode = 'on' | 'guard' | 'off';

type TextField = HTMLInputElement | HTMLTextAreaElement;

/** Inputs that hold no typed text. */
const NOT_TYPED = ['checkbox', 'radio', 'button', 'submit', 'reset'];

/** Only + or - (or * or ?) repeated (quick taps or a key held down), which is never the start of a real code. */
const ONLY_SHORTCUT = /^([+?*-])\1*$/;

/**
 * Listens to the keyboard of the whole document (focus does not have to be in an input) and emits the codes typed
 * by a barcode scanner: a fast burst ended by Enter. When the burst landed in a text field, the field goes back to what
 * it held before it, so the search box does not keep the code.
 */
@Injectable()
export class ScannerService implements OnDestroy {
  private readonly doc = inject(DOCUMENT);
  private config = DEFAULT_SCANNER_CONFIG;
  private detector = new ScannerDetector(this.config);
  private listening = false;
  /** The field the burst in progress is being typed into, as it was before its first key. */
  private before: { el: TextField; value: string } | null = null;
  private shortcuts: ReturnType<typeof setTimeout>[] = [];

  /** Emits each scanned code. */
  readonly scans$ = new Subject<string>();
  /** Emits the codes scanned over a dialog that cannot take them (nothing was added). */
  readonly rejected$ = new Subject<string>();

  mode: ScannerMode = 'on';

  private readonly onKeydown = (e: KeyboardEvent): void => {
    if (this.mode === 'off' || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
    const code = this.detector.feed(e.key, e.timeStamp);
    const burst = this.detector.burst;
    // A key of a scan is not a shortcut, whether it came before or after the + or -.
    if (!ONLY_SHORTCUT.test(burst)) this.dropShortcuts();
    if (burst.length === 1 && e.key.length === 1) this.before = this.snapshot();
    if (!code) return;
    e.preventDefault();
    e.stopPropagation();
    const field = this.before;
    this.before = null;
    if (this.mode === 'guard') {
      // A document or a voucher scanned into its own field. While the dialog is still opening the focus is in the page
      // behind it: that field takes nothing.
      if (field?.el.closest('[role="dialog"]') && !isNumeric(field.el)) return;
      this.putBack(field);
      this.rejected$.next(code);
      return;
    }
    this.putBack(field);
    this.scans$.next(code);
  };

  configure(config: Partial<ScannerConfig>): void {
    this.config = { ...DEFAULT_SCANNER_CONFIG, ...config };
    this.detector = new ScannerDetector(this.config);
  }

  /**
   * Runs the +, -, * or ? shortcut just pressed unless it turns out to be a character of a scanned code (`SKU-001`): that is
   * known once no other key arrives within the gap of a scanner.
   */
  shortcut(action: () => void): void {
    if (!ONLY_SHORTCUT.test(this.detector.burst)) return;
    const timer = setTimeout(() => {
      this.shortcuts = this.shortcuts.filter((t) => t !== timer);
      action();
    }, this.config.maxGapMs + 10);
    this.shortcuts.push(timer);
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
    this.before = null;
    this.dropShortcuts();
  }

  ngOnDestroy(): void {
    this.stop();
    this.scans$.complete();
    this.rejected$.complete();
  }

  private dropShortcuts(): void {
    this.shortcuts.forEach((t) => clearTimeout(t));
    this.shortcuts = [];
  }

  private snapshot(): { el: TextField; value: string } | null {
    const el = this.doc.activeElement;
    const typed =
      el instanceof HTMLTextAreaElement ||
      (el instanceof HTMLInputElement && !NOT_TYPED.includes(el.type));
    return typed ? { el, value: el.value } : null;
  }

  private putBack(field: { el: TextField; value: string } | null): void {
    if (!field || field.el.value === field.value) return;
    field.el.value = field.value;
    field.el.dispatchEvent(new Event('input', { bubbles: true }));
    if (this.mode === 'guard' && field.el.closest('[role="dialog"]')) field.el.select(); // typing again replaces it, as when the field got the focus
  }
}

const isNumeric = (el: TextField): boolean =>
  ['decimal', 'numeric'].includes(el.inputMode || el.getAttribute('inputmode') || '');
