// SPDX-License-Identifier: AGPL-3.0-or-later
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ifMatchInterceptor } from '@core/http/if-match.interceptor';
import { BranchesApi } from './branches.api';
import { BusinessApi, validateLogoFile } from './business.api';
import { PaymentMethodsApi } from './payment-methods.api';
import { RolesApi } from './roles.api';
import { SecurityApi } from './security.api';
import { UsersApi } from './users.api';

describe('admin api services', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([ifMatchInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('business: PATCH sends only the patch with If-Match', () => {
    TestBed.inject(BusinessApi).patch({ city: 'Cali' }, 7).subscribe();
    const r = http.expectOne('/settings/business');
    expect(r.request.method).toBe('PATCH');
    expect(r.request.headers.get('If-Match')).toBe('"7"');
    expect(r.request.body).toEqual({ city: 'Cali' });
    r.flush({});
  });

  it('business: logo is PUT multipart in the `file` field', () => {
    const file = new File(['x'], 'logo.png', { type: 'image/png' });
    TestBed.inject(BusinessApi).uploadLogo(file).subscribe();
    const r = http.expectOne('/settings/business/logo');
    expect(r.request.method).toBe('PUT');
    expect((r.request.body as FormData).get('file')).toBeInstanceOf(File);
    r.flush({});
  });

  it('logo validation mirrors the backend codes', () => {
    expect(validateLogoFile({ size: 10, type: 'image/png' })).toBeNull();
    expect(validateLogoFile({ size: 10, type: 'image/gif' })).toBe('LOGO_INVALID_TYPE');
    expect(validateLogoFile({ size: 1024 * 1024 + 1, type: 'image/svg+xml' })).toBe(
      'LOGO_TOO_LARGE',
    );
  });

  it('users: list maps the status filter and search', () => {
    TestBed.inject(UsersApi).list({ q: 'ana', status: 'LOCKED', cursor: 'c1' }).subscribe();
    const r = http.expectOne((x) => x.url === '/users');
    expect(r.request.params.get('q')).toBe('ana');
    expect(r.request.params.get('filter[status]')).toBe('locked');
    expect(r.request.params.get('cursor')).toBe('c1');
    r.flush({ data: [], next_cursor: null });
  });

  it('users: PATCH and PUT roles carry If-Match; reset-pin clears with null', () => {
    const api = TestBed.inject(UsersApi);
    api.update('u1', { full_name: 'Ana' }, 3).subscribe();
    const p = http.expectOne('/users/u1');
    expect(p.request.method).toBe('PATCH');
    expect(p.request.headers.get('If-Match')).toBe('"3"');
    p.flush({});

    api.setRoles('u1', [{ role_id: 'r1', branch_id: null }], 4).subscribe();
    const put = http.expectOne('/users/u1/roles');
    expect(put.request.method).toBe('PUT');
    expect(put.request.headers.get('If-Match')).toBe('"4"');
    expect(put.request.body).toEqual({ roles: [{ role_id: 'r1', branch_id: null }] });
    put.flush({});

    api.resetPin('u1', null).subscribe();
    expect(http.expectOne('/users/u1/reset-pin').request.body).toEqual({ pin: null });
  });

  it('roles: PATCH with If-Match and DELETE', () => {
    const api = TestBed.inject(RolesApi);
    api.update('r1', { name: 'X' }, 2).subscribe();
    const p = http.expectOne('/roles/r1');
    expect(p.request.headers.get('If-Match')).toBe('"2"');
    p.flush({});
    api.delete('r1').subscribe();
    expect(http.expectOne('/roles/r1').request.method).toBe('DELETE');
  });

  it('branches: cash settings PUT uses the stored version (0 when none)', () => {
    TestBed.inject(BranchesApi)
      .saveCashSettings(
        'reg1',
        {
          allow_shared_session: true,
          blind_close: true,
          opening_difference_threshold: '0.0000',
          closing_tolerance: '2000.0000',
          withdrawal_approval_threshold: null,
        },
        0,
      )
      .subscribe();
    const r = http.expectOne('/registers/reg1/cash-settings');
    expect(r.request.method).toBe('PUT');
    expect(r.request.headers.get('If-Match')).toBe('"0"');
    expect(r.request.body.withdrawal_approval_threshold).toBeNull();
    r.flush({});
  });

  it('branches: pairing code and revoke are POSTs', () => {
    const api = TestBed.inject(BranchesApi);
    api.createPairingCode('reg1').subscribe();
    expect(http.expectOne('/registers/reg1/pairing-codes').request.method).toBe('POST');
    api.revokeTerminal('t1').subscribe();
    expect(http.expectOne('/terminals/t1/revoke').request.method).toBe('POST');
  });

  it('payment methods: PATCH with If-Match', () => {
    TestBed.inject(PaymentMethodsApi).update('pm1', { name: 'Efectivo' }, 5).subscribe();
    const r = http.expectOne('/payment-methods/pm1');
    expect(r.request.method).toBe('PATCH');
    expect(r.request.headers.get('If-Match')).toBe('"5"');
    r.flush({});
  });

  it('security: PUT with If-Match, tolerant of both 2FA spellings', () => {
    let result: unknown;
    TestBed.inject(SecurityApi)
      .save(
        {
          min_length: 12,
          lockout_threshold: 5,
          lockout_window_minutes: 15,
          lockout_duration_minutes: 15,
          require_2fa_for_admins: true,
        },
        9,
      )
      .subscribe((v) => (result = v));
    const r = http.expectOne('/settings/security');
    expect(r.request.method).toBe('PUT');
    expect(r.request.headers.get('If-Match')).toBe('"9"');
    r.flush({ min_length: 12, require2fa_for_admins: true, version: 10 });
    expect(result).toMatchObject({ require_2fa_for_admins: true, version: 10 });
  });
});
