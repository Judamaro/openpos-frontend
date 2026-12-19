// SPDX-License-Identifier: AGPL-3.0-or-later
import { DOCUMENT } from '@angular/common';
import { Injectable, OnDestroy, inject } from '@angular/core';

/** Class of PrimeNG's modal masks (dialogs, confirm dialogs, drawers); they stay inside their component, not in `<body>`. */
export const OVERLAY_MASK = /(^|\s)p-(dialog|drawer)-mask(\s|$)/;

/**
 * Accessibility: returns keyboard focus to the element that opened a modal overlay once it closes.
 * PrimeNG traps focus inside dialogs and moves it in on open, but does not restore it on close, so keyboard and
 * screen-reader users would land on `<body>`. This service remembers the last focused element outside any overlay
 * and refocuses it when the last overlay mask leaves the DOM (only if focus was lost to `<body>`).
 */
@Injectable({ providedIn: 'root' })
export class FocusReturnService implements OnDestroy {
  private readonly doc = inject(DOCUMENT);
  private lastOutside: HTMLElement | null = null;
  /**
   * Where the focus goes when there is nothing to return it to (the opener is gone or disabled). Set by a page that has
   * a natural resting place for it, and cleared when it is left.
   */
  fallback: (() => void) | null = null;
  private observer: MutationObserver | null = null;

  private readonly onFocusIn = (e: FocusEvent): void => {
    const t = e.target;
    if (t instanceof HTMLElement && !this.inOverlay(t)) this.lastOutside = t;
  };

  constructor() {
    this.doc.addEventListener('focusin', this.onFocusIn);
    if (typeof MutationObserver !== 'undefined') {
      this.observer = new MutationObserver((records) => this.onMutations(records));
      this.observer.observe(this.doc.body, { childList: true, subtree: true });
    }
  }

  ngOnDestroy(): void {
    this.doc.removeEventListener('focusin', this.onFocusIn);
    this.observer?.disconnect();
  }

  private inOverlay(el: HTMLElement): boolean {
    return !!el.closest('.p-dialog-mask, .p-drawer-mask, .p-dialog, .p-drawer, .p-menu-overlay');
  }

  private isMask(n: Node): boolean {
    return n instanceof HTMLElement && OVERLAY_MASK.test(n.className?.toString() ?? '');
  }

  private onMutations(records: MutationRecord[]): void {
    const removed = records.some((r) => Array.from(r.removedNodes).some((n) => this.isMask(n)));
    if (!removed) return;
    if (this.doc.querySelector('.p-dialog-mask, .p-drawer-mask')) return; // another overlay is still open
    const active = this.doc.activeElement;
    const lost = !active || active === this.doc.body;
    const target = this.lastOutside;
    if (!lost) return;
    if (target && target.isConnected && !target.hasAttribute('disabled')) target.focus();
    else this.fallback?.();
  }
}
