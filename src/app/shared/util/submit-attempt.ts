// SPDX-License-Identifier: AGPL-3.0-or-later
import { isApiError } from '@core/api/problem';
import { uuid7 } from '@shared/util/uuid7';

/** No definite answer from the server (offline, 5xx): the request may or may not have been applied. */
export function isOutcomeUnknown(e: unknown): boolean {
  return !isApiError(e) || e.status === 0 || e.status >= 500;
}

/**
 * Identity of one logical submission (client id + Idempotency-Key). It is kept while the outcome is unknown
 * (network failure, 5xx) so a retry is the same operation, and renewed after a definite answer (success or a 4xx),
 * or when the user changes the form. An override retry inside one submission always reuses it.
 */
export class SubmitAttempt {
  private current: { id: string; key: string } | null = null;

  get(): { id: string; key: string } {
    return (this.current ??= { id: uuid7(), key: uuid7() });
  }

  reset(): void {
    this.current = null;
  }

  /** Call with the error of a failed submission: renews the attempt unless the outcome is unknown. */
  failed(e: unknown): void {
    if (!isOutcomeUnknown(e)) this.reset();
  }
}
