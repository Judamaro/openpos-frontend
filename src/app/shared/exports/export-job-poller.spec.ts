// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpHeaders, HttpResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@core/api/problem';
import { ExportJob } from './export.models';
import { ExportJobPoller, POLL_BACKOFF_MS, backoffDelay } from './export-job-poller';
import { ExportsApi } from './exports.api';

const job = (status: string, extra: Partial<ExportJob> = {}): ExportJob => ({
  job_id: 'j1',
  report: 'sales',
  format: 'CSV',
  status,
  row_count: 12000,
  created_at: '2026-12-01T10:00:00Z',
  completed_at: null,
  expires_at: null,
  error: null,
  download_url: null,
  ...extra,
});
const apiError = (status: number, code?: string) => new ApiError({ status, code });
const file = () =>
  new HttpResponse<Blob>({
    body: new Blob(['a,b']),
    headers: new HttpHeaders({ 'Content-Disposition': 'attachment; filename="ventas.csv"' }),
  });

describe('ExportJobPoller', () => {
  let get: ReturnType<typeof vi.fn<(id: string) => Observable<ExportJob>>>;
  let download: ReturnType<typeof vi.fn<(id: string) => Observable<HttpResponse<Blob>>>>;
  let clicks: ReturnType<typeof vi.spyOn>;
  let poller: ExportJobPoller;

  const setup = () => {
    TestBed.configureTestingModule({
      providers: [ExportJobPoller, { provide: ExportsApi, useValue: { get, download } }],
    });
    poller = TestBed.inject(ExportJobPoller);
  };
  const sequence = (...steps: (ExportJob | ApiError)[]) => {
    let i = 0;
    get.mockImplementation(() => {
      const s = steps[Math.min(i++, steps.length - 1)];
      return s instanceof ApiError ? throwError(() => s) : of(s);
    });
  };

  beforeEach(() => {
    vi.useFakeTimers();
    get = vi.fn();
    download = vi.fn(() => of(file()));
    (URL as unknown as { createObjectURL: unknown }).createObjectURL = vi.fn(() => 'blob:x');
    (URL as unknown as { revokeObjectURL: unknown }).revokeObjectURL = vi.fn();
    clicks = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    clicks.mockRestore();
    TestBed.resetTestingModule();
  });

  it('polls pending -> processing -> completed and then downloads the file', () => {
    sequence(job('PENDING'), job('PROCESSING'), job('COMPLETED'));
    setup();
    poller.start('j1', 'ventas.csv');
    expect(get).toHaveBeenCalledTimes(1);
    expect(poller.state().phase).toBe('polling');

    vi.advanceTimersByTime(POLL_BACKOFF_MS[0]);
    expect(get).toHaveBeenCalledTimes(2);
    expect(download).not.toHaveBeenCalled();

    vi.advanceTimersByTime(POLL_BACKOFF_MS[1]);
    expect(get).toHaveBeenCalledTimes(3);
    expect(download).toHaveBeenCalledWith('j1');
    expect(clicks).toHaveBeenCalledTimes(1);
    expect(poller.state().phase).toBe('done');

    vi.advanceTimersByTime(60_000);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('backs off between polls (1s, 1.5s, 2s, 3s, ... capped at 10s)', () => {
    sequence(job('PENDING'));
    setup();
    poller.start('j1');
    let calls = 1;
    for (const delay of POLL_BACKOFF_MS) {
      vi.advanceTimersByTime(delay - 1);
      expect(get).toHaveBeenCalledTimes(calls);
      vi.advanceTimersByTime(1);
      expect(get).toHaveBeenCalledTimes(++calls);
    }
    expect(backoffDelay(0)).toBe(1000);
    expect(backoffDelay(99)).toBe(10000);
    vi.advanceTimersByTime(10_000);
    expect(get).toHaveBeenCalledTimes(calls + 1);
  });

  it('stops on FAILED with the job error and never downloads', () => {
    sequence(job('PROCESSING'), job('FAILED', { error: 'boom' }));
    setup();
    poller.start('j1');
    vi.advanceTimersByTime(1000);
    expect(poller.state()).toMatchObject({ phase: 'failed', error: 'boom' });
    vi.advanceTimersByTime(60_000);
    expect(get).toHaveBeenCalledTimes(2);
    expect(download).not.toHaveBeenCalled();
  });

  it('treats status EXPIRED and a 410 on download as expired', () => {
    sequence(job('EXPIRED'));
    setup();
    poller.start('j1');
    expect(poller.state().phase).toBe('expired');

    sequence(job('COMPLETED'));
    download.mockReturnValue(throwError(() => apiError(410, 'EXPORT_EXPIRED')));
    poller.start('j1');
    expect(poller.state().phase).toBe('expired');
    expect(clicks).not.toHaveBeenCalled();
  });

  it('retries a 409 EXPORT_NOT_READY on download and then saves the file', () => {
    sequence(job('COMPLETED'));
    let n = 0;
    download.mockImplementation(() =>
      ++n === 1 ? throwError(() => apiError(409, 'EXPORT_NOT_READY')) : of(file()),
    );
    setup();
    poller.start('j1');
    expect(poller.state().phase).toBe('polling');
    vi.advanceTimersByTime(60_000);
    expect(download).toHaveBeenCalledTimes(2);
    expect(poller.state().phase).toBe('done');
  });

  it('cancel() stops polling for good', () => {
    sequence(job('PENDING'));
    setup();
    poller.start('j1');
    vi.advanceTimersByTime(1000);
    expect(get).toHaveBeenCalledTimes(2);
    poller.cancel();
    expect(poller.state().phase).toBe('cancelled');
    vi.advanceTimersByTime(120_000);
    expect(get).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('is stopped when its owner is destroyed', () => {
    sequence(job('PENDING'));
    setup();
    poller.start('j1');
    TestBed.resetTestingModule();
    vi.advanceTimersByTime(120_000);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('starting another job replaces the previous one', () => {
    sequence(job('PENDING'));
    setup();
    poller.start('j1');
    poller.start('j2');
    vi.advanceTimersByTime(1000);
    expect(get.mock.calls.map((c) => c[0])).toEqual(['j1', 'j2', 'j2']);
  });

  it('gives up after repeated transient failures but survives a single one', () => {
    sequence(apiError(503), job('COMPLETED'));
    setup();
    poller.start('j1');
    vi.advanceTimersByTime(1000);
    expect(poller.state().phase).toBe('done');

    sequence(apiError(503));
    poller.start('j1');
    vi.advanceTimersByTime(60_000);
    expect(poller.state().phase).toBe('error');
  });

  it('a 404 is a hard error', () => {
    sequence(apiError(404, 'NOT_FOUND'));
    setup();
    poller.start('j1');
    expect(poller.state().phase).toBe('error');
    expect(vi.getTimerCount()).toBe(0);
  });
});
