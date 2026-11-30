// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiClient } from '@core/api/api-client';

export interface SetupStatus {
  setup_completed: boolean;
  steps_pending: string[];
}

/** Cached result of `GET /setup/status` (public). Once the installation is completed it never changes. */
@Injectable({ providedIn: 'root' })
export class SetupStatusService {
  private readonly api = inject(ApiClient);
  private pending: Promise<boolean> | null = null;
  readonly completed = signal<boolean | null>(null);

  /** Resolves true when the wizard was already completed. Network failures resolve true (the 423 interceptor still covers a pending setup). */
  ensure(): Promise<boolean> {
    const cached = this.completed();
    if (cached === true) return Promise.resolve(true);
    this.pending ??= firstValueFrom(
      this.api.get<SetupStatus>('/setup/status', { skipAuth: true, skipErrorToast: true }),
    )
      .then((s) => {
        this.completed.set(s.setup_completed);
        return s.setup_completed;
      })
      .catch(() => true)
      .finally(() => (this.pending = null));
    return this.pending;
  }

  markCompleted(): void {
    this.completed.set(true);
  }

  invalidate(): void {
    this.completed.set(null);
  }
}
