// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpClient } from '@angular/common/http';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ApiClient } from '@core/api/api-client';
import { ApiError } from '@core/api/problem';
import { AuthTokens } from '@core/auth/auth.models';
import { AuthStore } from '@core/auth/auth.store';
import { TerminalStore } from '@core/terminal/terminal.store';
import { HTTP_INTERCEPTORS_CHAIN } from './index';

const tokens = (access: string, refresh = 'r2'): AuthTokens => ({
  access_token: access,
  refresh_token: refresh,
  expires_in: 900,
  user: { id: 'u1', username: 'admin', full_name: 'Admin', email: null, avatar_url: null },
  permissions: ['sales.create'],
  limits: { max_discount_percent: null, max_void_amount: null },
  branch_id: null,
  terminal_id: null,
  register_id: null,
  must_change_password: false,
});

describe('http interceptors', () => {
  let http: HttpClient;
  let api: ApiClient;
  let ctrl: HttpTestingController;
  let auth: AuthStore;
  const router = { navigateByUrl: vi.fn(), url: '/dashboard' };
  const toast = { add: vi.fn() };

  beforeEach(() => {
    localStorage.clear();
    router.navigateByUrl.mockReset();
    toast.add.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors(HTTP_INTERCEPTORS_CHAIN)),
        provideHttpClientTesting(),
        { provide: Router, useValue: router },
        { provide: MessageService, useValue: toast },
        {
          provide: TranslocoService,
          useValue: { getActiveLang: () => 'es', translate: (k: string) => k },
        },
      ],
    });
    http = TestBed.inject(HttpClient);
    api = TestBed.inject(ApiClient);
    ctrl = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthStore);
  });

  afterEach(() => ctrl.verify());

  it('prefixes the base url and sets language and request id headers', () => {
    api.get('/products').subscribe();
    const req = ctrl.expectOne('/api/v1/products');
    expect(req.request.headers.get('Accept-Language')).toBe('es');
    expect(req.request.headers.get('X-Request-Id')).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-/,
    );
    req.flush({});
  });

  it('does not prefix relative urls (i18n files)', () => {
    http.get('i18n/es.json').subscribe();
    ctrl.expectOne('i18n/es.json').flush({});
  });

  it('formats If-Match as a quoted version', () => {
    api.patch('/products/1', {}, { version: 7 }).subscribe();
    const req = ctrl.expectOne('/api/v1/products/1');
    expect(req.request.headers.get('If-Match')).toBe('"7"');
    req.flush({});
  });

  it('sends Idempotency-Key (given or generated) and X-Override-Token', () => {
    api.post('/sales', {}, { idempotencyKey: 'abc' }).subscribe();
    expect(ctrl.expectOne('/api/v1/sales').request.headers.get('Idempotency-Key')).toBe('abc');

    api.post('/sales', {}, { idempotencyKey: true, overrideToken: 'tok' }).subscribe();
    const req = ctrl.expectOne('/api/v1/sales');
    expect(req.request.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
    expect(req.request.headers.get('X-Override-Token')).toBe('tok');
    req.flush({});
  });

  it('adds X-Device-Token only when the terminal is paired', () => {
    api.get('/a').subscribe();
    expect(ctrl.expectOne('/api/v1/a').request.headers.has('X-Device-Token')).toBe(false);

    TestBed.inject(TerminalStore).set({
      device_token: 'dev',
      terminal_id: 't',
      register_id: null,
      branch_id: null,
    });
    api.get('/b').subscribe();
    expect(ctrl.expectOne('/api/v1/b').request.headers.get('X-Device-Token')).toBe('dev');
  });

  it('refreshes once for two concurrent 401 TOKEN_STALE and retries both with the new token', () => {
    auth.setSession(tokens('old', 'r1'));
    const results: unknown[] = [];
    api.get('/a').subscribe((v) => results.push(v));
    api.get('/b').subscribe((v) => results.push(v));

    const a = ctrl.expectOne('/api/v1/a');
    const b = ctrl.expectOne('/api/v1/b');
    expect(a.request.headers.get('Authorization')).toBe('Bearer old');
    const stale = { status: 401, statusText: 'Unauthorized' };
    a.flush({ status: 401, code: 'TOKEN_STALE' }, stale);
    b.flush({ status: 401, code: 'TOKEN_STALE' }, stale);

    const refresh = ctrl.match('/api/v1/auth/refresh');
    expect(refresh).toHaveLength(1);
    expect(refresh[0].request.body).toEqual({ refresh_token: 'r1' });
    refresh[0].flush(tokens('new'));

    const retryA = ctrl.expectOne('/api/v1/a');
    const retryB = ctrl.expectOne('/api/v1/b');
    expect(retryA.request.headers.get('Authorization')).toBe('Bearer new');
    expect(retryB.request.headers.get('Authorization')).toBe('Bearer new');
    retryA.flush('a');
    retryB.flush('b');
    expect(results).toEqual(['a', 'b']);
    expect(auth.refreshToken()).toBe('r2');
  });

  it('does not replay a 401 for a user who is no longer signed in', () => {
    auth.setSession(tokens('old', 'r1'));
    auth.user.set({ id: 'u2' } as never);
    let error: unknown;
    api
      .put('/stock-counts/k1/lines', {}, { asUser: 'u1', skipErrorToast: true })
      .subscribe({ error: (e) => (error = e) });
    ctrl
      .expectOne('/api/v1/stock-counts/k1/lines')
      .flush({ status: 401, code: 'TOKEN_STALE' }, { status: 401, statusText: 'x' });
    ctrl.expectNone('/api/v1/auth/refresh');
    expect((error as ApiError).status).toBe(401);
  });

  it('a refresh answered after another sign-in leaves the new session alone', () => {
    auth.setSession(tokens('old', 'r1'));
    let error: unknown;
    api
      .put('/stock-counts/k1/lines', {}, { asUser: 'u1', skipErrorToast: true })
      .subscribe({ error: (e) => (error = e) });
    ctrl
      .expectOne('/api/v1/stock-counts/k1/lines')
      .flush({ status: 401, code: 'TOKEN_STALE' }, { status: 401, statusText: 'x' });
    const refresh = ctrl.expectOne('/api/v1/auth/refresh');
    const next = tokens('other', 'r9');
    auth.setSession({ ...next, user: { ...next.user, id: 'u2' } });
    refresh.flush(tokens('late', 'r2'));
    ctrl.expectNone('/api/v1/stock-counts/k1/lines');
    expect(auth.accessToken()).toBe('other');
    expect(auth.user()?.id).toBe('u2');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect((error as ApiError).status).toBe(401);
  });

  it('does not replay an unbound request under a session signed in after it was sent', () => {
    auth.setSession(tokens('old', 'r1'));
    let error: unknown;
    api.post('/inventory/adjustments', {}, { skipErrorToast: true }).subscribe({
      error: (e) => (error = e),
    });
    auth.setSession(tokens('other', 'r9')); // the next cashier signs in before the answer
    ctrl
      .expectOne('/api/v1/inventory/adjustments')
      .flush({ status: 401, code: 'TOKEN_STALE' }, { status: 401, statusText: 'x' });
    ctrl.expectNone('/api/v1/auth/refresh');
    ctrl.expectNone('/api/v1/inventory/adjustments');
    expect((error as ApiError).status).toBe(401);
    expect(auth.accessToken()).toBe('other');
  });

  it('a refresh rejected after another sign-in does not log the new user out', () => {
    auth.setSession(tokens('old', 'r1'));
    api.get('/a').subscribe({ error: () => undefined });
    ctrl
      .expectOne('/api/v1/a')
      .flush({ status: 401, code: 'TOKEN_STALE' }, { status: 401, statusText: 'x' });
    const refresh = ctrl.expectOne('/api/v1/auth/refresh');
    auth.setSession(tokens('other', 'r9'));
    refresh.flush({ status: 401, code: 'REFRESH_REUSED' }, { status: 401, statusText: 'x' });
    expect(auth.accessToken()).toBe('other');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('does not refresh nor log out on 401 OVERRIDE_INVALID (used or expired override token)', () => {
    auth.setSession(tokens('old', 'r1'));
    let error: unknown;
    api
      .post('/sales/s1/void', {}, { overrideToken: 'used', skipErrorToast: true })
      .subscribe({ error: (e) => (error = e) });
    ctrl
      .expectOne('/api/v1/sales/s1/void')
      .flush({ status: 401, code: 'OVERRIDE_INVALID' }, { status: 401, statusText: 'x' });
    ctrl.expectNone('/api/v1/auth/refresh');
    expect(auth.accessToken()).toBe('old');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect((error as ApiError).code).toBe('OVERRIDE_INVALID');
  });

  it('clears the session and goes to login when the refresh fails', () => {
    auth.setSession(tokens('old', 'r1'));
    let error: unknown;
    api.get('/a').subscribe({ error: (e) => (error = e) });
    ctrl
      .expectOne('/api/v1/a')
      .flush({ status: 401, code: 'TOKEN_STALE' }, { status: 401, statusText: 'x' });
    ctrl
      .expectOne('/api/v1/auth/refresh')
      .flush({ status: 401, code: 'REFRESH_REUSED' }, { status: 401, statusText: 'x' });
    expect(auth.accessToken()).toBeNull();
    expect(auth.refreshToken()).toBeNull();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/auth/login');
    expect(error).toBeInstanceOf(ApiError);
  });

  it('keeps the session when the refresh is rate limited (429)', () => {
    auth.setSession(tokens('old', 'r1'));
    let error: unknown;
    api.get('/a').subscribe({ error: (e) => (error = e) });
    ctrl
      .expectOne('/api/v1/a')
      .flush({ status: 401, code: 'TOKEN_STALE' }, { status: 401, statusText: 'x' });
    ctrl
      .expectOne('/api/v1/auth/refresh')
      .flush({ status: 429, code: 'RATE_LIMITED' }, { status: 429, statusText: 'x' });
    expect(auth.refreshToken()).toBe('r1');
    expect(router.navigateByUrl).not.toHaveBeenCalledWith('/auth/login');
    expect(error).toBeInstanceOf(ApiError);
  });

  it('redirects to /setup on 423 SETUP_REQUIRED without a toast', () => {
    let error: unknown;
    api.get('/products').subscribe({ error: (e) => (error = e) });
    ctrl
      .expectOne('/api/v1/products')
      .flush(
        { status: 423, code: 'SETUP_REQUIRED', title: 'Setup required' },
        { status: 423, statusText: 'Locked' },
      );
    expect(router.navigateByUrl).toHaveBeenCalledWith('/setup');
    expect(toast.add).not.toHaveBeenCalled();
    expect((error as ApiError).code).toBe('SETUP_REQUIRED');
  });

  it('shows a maintenance toast on 503', () => {
    api.get('/x').subscribe({ error: () => undefined });
    ctrl
      .expectOne('/api/v1/x')
      .flush({ status: 503, code: 'MAINTENANCE_MODE' }, { status: 503, statusText: 'x' });
    expect(toast.add).toHaveBeenCalledWith(
      expect.objectContaining({ severity: 'warn', summary: 'errors.maintenance.title' }),
    );
  });

  it('maps other errors to a toast with title/detail and exposes the ApiError, unless skipped', () => {
    let error: unknown;
    api.post('/customers', {}).subscribe({ error: (e) => (error = e) });
    ctrl.expectOne('/api/v1/customers').flush(
      {
        status: 409,
        code: 'DUPLICATE',
        title: 'Duplicado',
        detail: 'Ya existe',
        existing_id: 'c1',
        errors: [{ field: 'tax_id', code: 'DUP', message: 'm' }],
      },
      { status: 409, statusText: 'Conflict' },
    );
    expect(toast.add).toHaveBeenCalledWith(
      expect.objectContaining({ severity: 'error', summary: 'Duplicado', detail: 'Ya existe' }),
    );
    const e = error as ApiError;
    expect(e.extra('existing_id')).toBe('c1');
    expect(e.fieldErrors[0].field).toBe('tax_id');

    toast.add.mockReset();
    api.get('/y', { skipErrorToast: true }).subscribe({ error: () => undefined });
    ctrl
      .expectOne('/api/v1/y')
      .flush({ status: 412, code: 'PRECONDITION_FAILED' }, { status: 412, statusText: 'x' });
    expect(toast.add).not.toHaveBeenCalled();
  });

  it('redirects to /auth/change-password on 403 PASSWORD_CHANGE_REQUIRED without a toast', () => {
    let error: unknown;
    api.get('/sales').subscribe({ error: (e) => (error = e) });
    ctrl
      .expectOne('/api/v1/sales')
      .flush(
        { status: 403, code: 'FORBIDDEN', detail: 'PASSWORD_CHANGE_REQUIRED' },
        { status: 403, statusText: 'Forbidden' },
      );
    expect(error).toBeInstanceOf(ApiError);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/auth/change-password');
    expect(toast.add).not.toHaveBeenCalled();
  });
});
