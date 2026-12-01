// SPDX-License-Identifier: AGPL-3.0-or-later
import { signal } from '@angular/core';

/**
 * Holds a secret that the backend shows exactly once (API key). It lives only in memory, never in storage,
 * and `dismiss()` wipes it: after the dialog closes it cannot be retrieved again.
 */
export class SecretOnce {
  private readonly current = signal<string | null>(null);
  readonly value = this.current.asReadonly();

  show(secret: string): void {
    this.current.set(secret);
  }

  dismiss(): void {
    this.current.set(null);
  }
}
