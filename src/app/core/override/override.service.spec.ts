// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { Observable, firstValueFrom, of, throwError } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { ApiError } from '@core/api/problem';
import { OverrideService, withOverride } from './override.service';
import { FALLBACK_SENSITIVE_PERMISSIONS, PermissionCatalog } from './sensitive-permissions';

const forbidden = (code: string, detail?: string) => new ApiError({ status: 403, code, detail });

describe('withOverride', () => {
  const catalog = { isSensitive: vi.fn() };
  const api = { post: vi.fn(), get: vi.fn() };
  let service: OverrideService;

  beforeEach(() => {
    catalog.isSensitive.mockReset().mockResolvedValue(true);
    TestBed.configureTestingModule({
      providers: [
        { provide: PermissionCatalog, useValue: catalog },
        { provide: ApiClient, useValue: api },
      ],
    });
    service = TestBed.inject(OverrideService);
  });

  const run = <T>(fn: (t?: string) => Observable<T>, opts = {}) =>
    TestBed.runInInjectionContext(() => withOverride(fn, opts));

  it('skips queued prompts that are no longer active and never authorizes them', async () => {
    let alive = true;
    const first = service.request('a.b');
    const stale = service.request('c.d', undefined, () => alive);
    const third = service.request('e.f');
    alive = false;
    service.complete(null); // closes the first; the stale one is skipped
    expect(await first).toBeNull();
    expect(await stale).toBeNull();
    expect(service.prompt()?.permission).toBe('e.f');
    service.complete('t');
    expect(await third).toBe('t');
  });

  it('closes an inactive prompt instead of sending credentials for it', async () => {
    let alive = true;
    const p = service.request('a.b', undefined, () => alive);
    alive = false;
    expect(service.dropInactive()).toBe(true);
    expect(await p).toBeNull();
    expect(service.prompt()).toBeNull();
  });

  it('passes through a successful call without asking for an override', async () => {
    const spy = vi.spyOn(service, 'request');
    const fn = vi.fn().mockReturnValue(of('ok'));
    expect(await firstValueFrom(run(fn))).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
    expect(spy).not.toHaveBeenCalled();
  });

  it('retries once with the override token after a sensitive FORBIDDEN', async () => {
    const spy = vi.spyOn(service, 'request').mockResolvedValue('tok-1');
    const fn = vi
      .fn()
      .mockReturnValueOnce(throwError(() => forbidden('FORBIDDEN', 'sales.void')))
      .mockReturnValueOnce(of('voided'));
    expect(await firstValueFrom(run(fn, { context: { sale_id: 's1' } }))).toBe('voided');
    expect(spy).toHaveBeenCalledWith('sales.void', { sale_id: 's1' });
    expect(fn.mock.calls.map((c) => c[0])).toEqual([undefined, 'tok-1']);
  });

  it('propagates the original error when the supervisor cancels', async () => {
    vi.spyOn(service, 'request').mockResolvedValue(null);
    const original = forbidden('DISCOUNT_LIMIT_EXCEEDED');
    const fn = vi.fn().mockReturnValue(throwError(() => original));
    await expect(firstValueFrom(run(fn))).rejects.toBe(original);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('uses the permission mapped to the error code', async () => {
    const spy = vi.spyOn(service, 'request').mockResolvedValue('t');
    const fn = vi
      .fn()
      .mockReturnValueOnce(throwError(() => forbidden('ADJUSTMENT_APPROVAL_REQUIRED')))
      .mockReturnValueOnce(of(1));
    await firstValueFrom(run(fn));
    expect(spy).toHaveBeenCalledWith('inventory.adjust.approve', undefined);
  });

  it('does not ask for an override when the denied permission is not sensitive', async () => {
    catalog.isSensitive.mockResolvedValue(false);
    const spy = vi.spyOn(service, 'request');
    const original = forbidden('FORBIDDEN', 'catalog.read');
    await expect(firstValueFrom(run(() => throwError(() => original)))).rejects.toBe(original);
    expect(spy).not.toHaveBeenCalled();
  });

  it('ignores PASSWORD_CHANGE_REQUIRED, other statuses and non-API errors', async () => {
    const spy = vi.spyOn(service, 'request');
    for (const e of [
      forbidden('FORBIDDEN', 'PASSWORD_CHANGE_REQUIRED'),
      new ApiError({ status: 409, code: 'FORBIDDEN', detail: 'sales.void' }),
      new Error('boom'),
    ]) {
      await expect(firstValueFrom(run(() => throwError(() => e)))).rejects.toBe(e);
    }
    expect(spy).not.toHaveBeenCalled();
  });

  it('retries only once: a second 403 propagates', async () => {
    vi.spyOn(service, 'request').mockResolvedValue('tok');
    const second = forbidden('FORBIDDEN', 'sales.void');
    const fn = vi
      .fn()
      .mockReturnValueOnce(throwError(() => forbidden('FORBIDDEN', 'sales.void')))
      .mockReturnValueOnce(throwError(() => second));
    await expect(firstValueFrom(run(fn))).rejects.toBe(second);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('posts the supervisor credentials to /auth/override and resolves the token', async () => {
    api.post.mockReturnValue(of({ override_token: 'abc', expires_at: 'x' }));
    const p = service.request('sales.void', { sale_id: 's1' });
    const token = await firstValueFrom(service.authorize(' Boss ', '1234'));
    expect(token).toBe('abc');
    expect(api.post).toHaveBeenCalledWith(
      '/auth/override',
      {
        supervisor_username: 'boss',
        pin: '1234',
        permission: 'sales.void',
        context: { sale_id: 's1' },
      },
      { skipErrorToast: true },
    );
    service.complete(token);
    expect(await p).toBe('abc');
    expect(service.prompt()).toBeNull();
  });

  it('binds the supervisor exchange to the user the action was made for', async () => {
    api.post.mockReturnValue(of({ override_token: 'abc', expires_at: 'x' }));
    void service.request('inventory.count.approve', undefined, () => true, 'u1');
    await firstValueFrom(service.authorize('boss', '1234'));
    expect(api.post).toHaveBeenCalledWith('/auth/override', expect.anything(), {
      skipErrorToast: true,
      asUser: 'u1',
    });
    service.complete(null);
  });

  it('keeps a fallback sensitive list in sync with the backend', () => {
    expect(FALLBACK_SENSITIVE_PERMISSIONS.size).toBe(23);
    expect(FALLBACK_SENSITIVE_PERMISSIONS.has('sales.void')).toBe(true);
    expect(FALLBACK_SENSITIVE_PERMISSIONS.has('cash.session.release')).toBe(true);
  });
});
