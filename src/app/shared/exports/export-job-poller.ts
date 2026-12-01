// SPDX-License-Identifier: AGPL-3.0-or-later
import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { saveResponse } from '@shared/util/download';
import { ExportJob } from './export.models';
import { ExportsApi } from './exports.api';

/** Delays between two polls (ms); the last value repeats. Starts fast for small jobs, then relaxes. */
export const POLL_BACKOFF_MS: readonly number[] = [1000, 1500, 2000, 3000, 5000, 8000, 10000];
/** Consecutive transient failures (network / 5xx) tolerated before giving up. */
export const MAX_TRANSIENT_FAILURES = 3;
/** Retries of a 409 EXPORT_NOT_READY on download before reporting an error. */
export const MAX_NOT_READY_RETRIES = 5;

export const backoffDelay = (attempt: number): number =>
  POLL_BACKOFF_MS[Math.min(attempt, POLL_BACKOFF_MS.length - 1)];

export type ExportPhase =
  'idle' | 'polling' | 'downloading' | 'done' | 'failed' | 'expired' | 'error' | 'cancelled';

export interface ExportState {
  phase: ExportPhase;
  job: ExportJob | null;
  /** Failure message of the job (`failed`) or the API error (`error`). */
  error: unknown;
}

const IDLE: ExportState = { phase: 'idle', job: null, error: null };

/**
 * Follows an asynchronous export job (`202 Accepted` of a report/export endpoint): polls `GET /exports/{job}` with
 * backoff until COMPLETED / FAILED / EXPIRED, then downloads `/exports/{job}/download`.
 * Stops on its own on a terminal state, on `cancel()`, on `start()` of another job and when its owner is destroyed.
 * Provide it in the component (`providers: [ExportJobPoller]`) so the lifetime matches the screen.
 *
 * - 410 EXPORT_EXPIRED (or status EXPIRED) -> phase `expired`; 409 EXPORT_NOT_READY on download -> polls again.
 */
@Injectable()
export class ExportJobPoller {
  private readonly exports = inject(ExportsApi);

  readonly state = signal<ExportState>(IDLE);

  private timer: ReturnType<typeof setTimeout> | null = null;
  private sub: Subscription | null = null;
  private runId = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  /** Starts following `jobId`; the file is saved as `fallbackName` when the server sends no file name. */
  start(jobId: string, fallbackName = 'export'): void {
    this.stop();
    const run = ++this.runId;
    this.state.set({ phase: 'polling', job: null, error: null });
    this.poll(jobId, fallbackName, run, 0, 0, 0);
  }

  /** Stops polling/downloading; the state becomes `cancelled`. */
  cancel(): void {
    if (this.state().phase === 'polling' || this.state().phase === 'downloading') {
      this.stop();
      this.state.update((s) => ({ ...s, phase: 'cancelled' }));
    }
  }

  reset(): void {
    this.stop();
    this.state.set(IDLE);
  }

  private stop(): void {
    this.runId++;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.sub?.unsubscribe();
    this.sub = null;
  }

  private later(run: number, ms: number, fn: () => void): void {
    this.timer = setTimeout(() => {
      this.timer = null;
      if (run === this.runId) fn();
    }, ms);
  }

  private poll(
    jobId: string,
    name: string,
    run: number,
    attempt: number,
    failures: number,
    notReady: number,
  ): void {
    this.sub = this.exports.get(jobId).subscribe({
      next: (job) => {
        if (run !== this.runId) return;
        this.state.set({ phase: 'polling', job, error: null });
        const status = job.status.toUpperCase();
        if (status === 'COMPLETED') this.download(jobId, name, run, job, notReady);
        else if (status === 'FAILED') this.finish('failed', job, job.error);
        else if (status === 'EXPIRED') this.finish('expired', job, null);
        else
          this.later(run, backoffDelay(attempt), () =>
            this.poll(jobId, name, run, attempt + 1, 0, notReady),
          );
      },
      error: (e: unknown) => {
        if (run !== this.runId) return;
        if (isApiError(e) && e.status === 410) return this.finish('expired', this.state().job, e);
        const transient = isApiError(e) && (e.status === 0 || e.status >= 500);
        if (transient && failures + 1 < MAX_TRANSIENT_FAILURES) {
          this.later(run, backoffDelay(attempt), () =>
            this.poll(jobId, name, run, attempt + 1, failures + 1, notReady),
          );
        } else {
          this.finish('error', this.state().job, e);
        }
      },
    });
  }

  private download(
    jobId: string,
    name: string,
    run: number,
    job: ExportJob,
    notReady: number,
  ): void {
    this.state.set({ phase: 'downloading', job, error: null });
    this.sub = this.exports.download(jobId).subscribe({
      next: (resp) => {
        if (run !== this.runId) return;
        saveResponse(resp, name);
        this.finish('done', job, null);
      },
      error: (e: unknown) => {
        if (run !== this.runId) return;
        if (isApiError(e) && e.status === 410) return this.finish('expired', job, e);
        if (isApiError(e) && e.status === 409 && notReady < MAX_NOT_READY_RETRIES) {
          this.state.set({ phase: 'polling', job, error: null });
          this.later(run, backoffDelay(notReady), () =>
            this.poll(jobId, name, run, notReady + 1, 0, notReady + 1),
          );
          return;
        }
        this.finish('error', job, e);
      },
    });
  }

  private finish(phase: ExportPhase, job: ExportJob | null, error: unknown): void {
    this.sub = null;
    this.state.set({ phase, job, error });
  }
}
