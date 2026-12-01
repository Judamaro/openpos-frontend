// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, effect, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { firstValueFrom } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { isApiError } from '@core/api/problem';
import { AuthStore } from '@core/auth/auth.store';
import { APP_VERSION, HEARTBEAT_INTERVAL_MS } from '@core/config/session.config';
import { TerminalStore } from './terminal.store';

/** Tells the backend every 60 s that a paired terminal is alive; a 401 means the terminal was revoked (CFG-04). */
@Injectable({ providedIn: 'root' })
export class HeartbeatService {
  private readonly api = inject(ApiClient);
  private readonly terminal = inject(TerminalStore);
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  constructor() {
    effect((onCleanup) => {
      if (!this.terminal.isPaired()) return;
      const id = setInterval(() => void this.beat(), HEARTBEAT_INTERVAL_MS);
      onCleanup(() => clearInterval(id));
    });
  }

  /** One heartbeat. Public for tests. */
  async beat(): Promise<void> {
    try {
      await firstValueFrom(
        this.api.post(
          '/terminals/current/heartbeat',
          { app_version: APP_VERSION },
          { skipAuth: true, skipErrorToast: true },
        ),
      );
    } catch (e) {
      if (isApiError(e) && e.status === 401) this.onRevoked();
    }
  }

  private onRevoked(): void {
    this.terminal.clear();
    this.auth.clearSession();
    this.toast.add({
      severity: 'warn',
      summary: this.i18n.translate('terminal.revoked.title'),
      detail: this.i18n.translate('terminal.revoked.detail'),
      life: 10000,
    });
    void this.router.navigateByUrl('/auth/login');
  }
}
