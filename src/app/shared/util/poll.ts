// SPDX-License-Identifier: AGPL-3.0-or-later
import { Observable, exhaustMap, takeWhile, timer } from 'rxjs';

export interface PollableJob {
  status: string;
}

const TERMINAL = new Set(['COMPLETED', 'FAILED', 'EXPIRED', 'CANCELLED', 'CANCELED']);

/** Default terminal check for export/import jobs (case-insensitive). */
export const isTerminalJobStatus = (status: string): boolean => TERMINAL.has(status.toUpperCase());

/**
 * Polls `fetch` every `intervalMs` until `isTerminal` is true; emits every state and completes after the terminal one.
 * Unsubscribing stops the polling. Requests never overlap.
 */
export function pollJob<T extends PollableJob>(
  fetch: () => Observable<T>,
  opts: { intervalMs?: number; isTerminal?: (job: T) => boolean } = {},
): Observable<T> {
  const isTerminal = opts.isTerminal ?? ((j: T) => isTerminalJobStatus(j.status));
  return timer(0, opts.intervalMs ?? 1500).pipe(
    exhaustMap(() => fetch()),
    takeWhile((job) => !isTerminal(job), true),
  );
}
