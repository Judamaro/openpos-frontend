// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { of, throwError } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { ApiError } from '@core/api/problem';
import { AuthStore } from '@core/auth/auth.store';
import { HeartbeatService } from './heartbeat.service';
import { TerminalStore } from './terminal.store';

describe('HeartbeatService', () => {
  const api = { post: vi.fn() };
  const router = { navigateByUrl: vi.fn(), url: '/' };
  const toast = { add: vi.fn() };
  let svc: HeartbeatService;
  let terminal: TerminalStore;
  let auth: AuthStore;

  beforeEach(() => {
    localStorage.clear();
    api.post.mockReset();
    router.navigateByUrl.mockReset();
    toast.add.mockReset();
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiClient, useValue: api },
        { provide: Router, useValue: router },
        { provide: MessageService, useValue: toast },
        {
          provide: TranslocoService,
          useValue: { translate: (k: string) => k, getActiveLang: () => 'es' },
        },
      ],
    });
    terminal = TestBed.inject(TerminalStore);
    auth = TestBed.inject(AuthStore);
    terminal.set({ device_token: 'd', terminal_id: 't', register_id: 'r', branch_id: 'b' });
    svc = TestBed.inject(HeartbeatService);
  });

  it('posts the heartbeat with the app version, without auth or toast', async () => {
    api.post.mockReturnValue(of({}));
    await svc.beat();
    expect(api.post).toHaveBeenCalledWith(
      '/terminals/current/heartbeat',
      { app_version: expect.any(String) },
      { skipAuth: true, skipErrorToast: true },
    );
    expect(terminal.isPaired()).toBe(true);
  });

  it('clears the terminal and the session on 401 (revoked) and sends the user to login', async () => {
    auth.accessToken.set('a');
    api.post.mockReturnValue(
      throwError(() => new ApiError({ status: 401, code: 'UNAUTHENTICATED' })),
    );
    await svc.beat();
    expect(terminal.isPaired()).toBe(false);
    expect(auth.accessToken()).toBeNull();
    expect(toast.add).toHaveBeenCalledWith(expect.objectContaining({ severity: 'warn' }));
    expect(router.navigateByUrl).toHaveBeenCalledWith('/auth/login');
  });

  it('ignores transient failures', async () => {
    api.post.mockReturnValue(throwError(() => new ApiError({ status: 0 })));
    await svc.beat();
    expect(terminal.isPaired()).toBe(true);
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });
});
