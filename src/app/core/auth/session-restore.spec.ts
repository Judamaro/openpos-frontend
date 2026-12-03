// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { ApiError } from '@core/api/problem';
import { TerminalStore } from '@core/terminal/terminal.store';
import { AuthStore } from './auth.store';
import { SessionService } from './session.service';

const fail = (status: number, retryAfter?: number) =>
  throwError(() => new ApiError({ status, title: 'x' }, retryAfter));

describe('SessionService.restore', () => {
  let refresh: ReturnType<typeof vi.fn<() => Observable<unknown>>>;
  let clearSession: ReturnType<typeof vi.fn>;

  const restore = () => TestBed.inject(SessionService).restore();

  beforeEach(() => {
    refresh = vi.fn<() => Observable<unknown>>();
    clearSession = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthStore, useValue: { refreshToken: () => 'r1', refresh, clearSession } },
        { provide: ApiClient, useValue: {} },
        { provide: TerminalStore, useValue: {} },
        { provide: Router, useValue: {} },
      ],
    });
  });

  it('ends the session when the token is rejected', async () => {
    refresh.mockReturnValue(fail(401));
    await restore();
    expect(clearSession).toHaveBeenCalled();
  });

  it('keeps the token when offline or on a server error', async () => {
    refresh.mockReturnValueOnce(fail(0)).mockReturnValueOnce(fail(503));
    await restore();
    await restore();
    expect(clearSession).not.toHaveBeenCalled();
  });

  it('waits for Retry-After once when rate limited, then succeeds', async () => {
    vi.useFakeTimers();
    try {
      refresh.mockReturnValueOnce(fail(429, 2)).mockReturnValueOnce(of({}));
      const done = restore();
      await vi.advanceTimersByTimeAsync(2000);
      await done;
      expect(refresh).toHaveBeenCalledTimes(2);
      expect(clearSession).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the token when still rate limited after the retry', async () => {
    vi.useFakeTimers();
    try {
      refresh.mockReturnValue(fail(429, 1));
      const done = restore();
      await vi.advanceTimersByTimeAsync(1000);
      await done;
      expect(refresh).toHaveBeenCalledTimes(2);
      expect(clearSession).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
