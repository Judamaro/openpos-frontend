// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  RouterStateSnapshot,
  UrlTree,
  provideRouter,
} from '@angular/router';
import { of, throwError } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { TerminalStore } from '@core/terminal/terminal.store';
import { AuthStore } from './auth.store';
import {
  authGuard,
  guestGuard,
  mustChangePasswordGuard,
  setupGuard,
  setupPendingGuard,
} from './guards';

const route = {} as ActivatedRouteSnapshot;
const state = (url: string) => ({ url }) as RouterStateSnapshot;
const run = (guard: typeof authGuard, url = '/sales') =>
  TestBed.runInInjectionContext(() => guard(route, state(url)));

describe('guards', () => {
  const api = { get: vi.fn() };

  beforeEach(() => {
    localStorage.clear();
    api.get.mockReset();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: ApiClient, useValue: api }],
    });
  });

  describe('setupGuard', () => {
    it('lets the user through when the installation is completed and caches the answer', async () => {
      api.get.mockReturnValue(of({ setup_completed: true, steps_pending: [] }));
      expect(await run(setupGuard)).toBe(true);
      expect(await run(setupGuard)).toBe(true);
      expect(api.get).toHaveBeenCalledTimes(1);
    });

    it('redirects to /setup while the installation is pending', async () => {
      api.get.mockReturnValue(of({ setup_completed: false, steps_pending: ['business'] }));
      const r = (await run(setupGuard)) as UrlTree;
      expect(r.toString()).toBe('/setup');
    });

    it('does not block when the status cannot be read', async () => {
      api.get.mockReturnValue(throwError(() => new Error('offline')));
      expect(await run(setupGuard)).toBe(true);
    });

    it('setupPendingGuard sends a completed installation to /auth/login', async () => {
      api.get.mockReturnValue(of({ setup_completed: true, steps_pending: [] }));
      expect(((await run(setupPendingGuard)) as UrlTree).toString()).toBe('/auth/login');
    });

    it('setupPendingGuard lets the wizard open while pending', async () => {
      api.get.mockReturnValue(of({ setup_completed: false, steps_pending: [] }));
      expect(await run(setupPendingGuard)).toBe(true);
    });
  });

  describe('authGuard', () => {
    it('redirects to login keeping the return URL', () => {
      const r = run(authGuard, '/sales?x=1') as UrlTree;
      expect(r.toString()).toBe('/auth/login?returnUrl=%2Fsales%3Fx%3D1');
    });

    it('redirects to the PIN screen on a paired terminal', () => {
      TestBed.inject(TerminalStore).set({
        device_token: 'd',
        terminal_id: 't',
        register_id: 'r',
        branch_id: 'b',
      });
      expect((run(authGuard, '/cash') as UrlTree).toString()).toBe('/auth/pin?returnUrl=%2Fcash');
    });

    it('allows an authenticated user', () => {
      TestBed.inject(AuthStore).accessToken.set('a');
      expect(run(authGuard)).toBe(true);
    });
  });

  describe('mustChangePasswordGuard / guestGuard', () => {
    it('forces /auth/change-password', () => {
      const auth = TestBed.inject(AuthStore);
      auth.accessToken.set('a');
      auth.mustChangePassword.set(true);
      expect((run(mustChangePasswordGuard) as UrlTree).toString()).toBe('/auth/change-password');
    });

    it('guestGuard sends signed-in users away from login', () => {
      TestBed.inject(AuthStore).accessToken.set('a');
      expect(run(guestGuard)).toBeInstanceOf(UrlTree);
    });

    it('guestGuard allows signed-out users', () => {
      expect(run(guestGuard)).toBe(true);
    });
  });
});
