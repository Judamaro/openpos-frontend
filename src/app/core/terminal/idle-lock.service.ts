// SPDX-License-Identifier: AGPL-3.0-or-later
import { DOCUMENT } from '@angular/common';
import { Injectable, effect, inject } from '@angular/core';
import { AuthStore } from '@core/auth/auth.store';
import { SessionService } from '@core/auth/session.service';
import { IDLE_LOCK_MINUTES } from '@core/config/session.config';
import { TerminalStore } from './terminal.store';

const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel'] as const;

/** Locks a paired terminal after inactivity: logout (cash session untouched) and PIN screen with the user preselected. */
@Injectable({ providedIn: 'root' })
export class IdleLockService {
  private readonly doc = inject(DOCUMENT);
  private readonly terminal = inject(TerminalStore);
  private readonly auth = inject(AuthStore);
  private readonly session = inject(SessionService);

  /** Overridable in tests. */
  timeoutMs = IDLE_LOCK_MINUTES * 60_000;

  constructor() {
    effect((onCleanup) => {
      if (!this.terminal.isPaired() || !this.auth.accessToken()) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let last = 0;
      const arm = () => {
        clearTimeout(timer);
        timer = setTimeout(() => void this.session.switchCashier(true), this.timeoutMs);
      };
      const onActivity = () => {
        const now = Date.now();
        if (now - last < 1000) return; // throttle pointermove/wheel
        last = now;
        arm();
      };
      arm();
      for (const ev of ACTIVITY_EVENTS)
        this.doc.addEventListener(ev, onActivity, { passive: true });
      onCleanup(() => {
        clearTimeout(timer);
        for (const ev of ACTIVITY_EVENTS) this.doc.removeEventListener(ev, onActivity);
      });
    });
  }
}
