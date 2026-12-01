// SPDX-License-Identifier: AGPL-3.0-or-later
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { firstValueFrom } from 'rxjs';
import { ApiError } from '@core/api/problem';
import { HTTP_INTERCEPTORS_CHAIN } from '@core/http';
import { CustomersApi } from './customers.api';

describe('customers api', () => {
  let http: HttpTestingController;
  let api: CustomersApi;
  const match = (method: string, path: string) => (r: { method: string; urlWithParams: string }) =>
    r.method === method && r.urlWithParams.endsWith(path);

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors(HTTP_INTERCEPTORS_CHAIN)),
        provideHttpClientTesting(),
        { provide: Router, useValue: { navigateByUrl: vi.fn(), url: '/customers' } },
        { provide: MessageService, useValue: { add: vi.fn() } },
        {
          provide: TranslocoService,
          useValue: { getActiveLang: () => 'es', translate: (k: string) => k },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    api = TestBed.inject(CustomersApi);
  });
  afterEach(() => http.verify());

  it('search: GET /customers/search?q=&limit= unwraps `data`', async () => {
    const p = firstValueFrom(api.search('ana', 20));
    const r = http.expectOne(match('GET', '/customers/search?q=ana&limit=20'));
    r.flush({ data: [{ id: 'c1', full_name: 'Ana' }], next_cursor: null });
    expect((await p).map((c) => c.id)).toEqual(['c1']);
  });

  it('create: POST /customers; the body only carries strings and booleans (no decimals exist in this module)', () => {
    api
      .create({
        id: '019',
        type: 'PERSON',
        full_name: 'Ana',
        document_type: 'CC',
        document_number: '123456',
        marketing_opt_in: true,
        privacy_policy_version: 'v1',
      })
      .subscribe();
    const r = http.expectOne(match('POST', '/customers'));
    expect(r.request.headers.has('If-Match')).toBe(false);
    for (const v of Object.values(r.request.body as Record<string, unknown>)) {
      expect(['string', 'boolean']).toContain(typeof v);
    }
    expect((r.request.body as { marketing_opt_in: boolean }).marketing_opt_in).toBe(true);
    r.flush({});
  });

  it('update: PATCH with If-Match "<version>"; null clears a field, omitted fields stay out of the body', () => {
    api.update('c1', 7, { phone: null, notes: 'vip' }).subscribe();
    const r = http.expectOne(match('PATCH', '/customers/c1'));
    expect(r.request.headers.get('If-Match')).toBe('"7"');
    expect(r.request.body).toEqual({ phone: null, notes: 'vip' });
    expect('full_name' in (r.request.body as object)).toBe(false);
    r.flush({});
  });

  it('sales history, stats and export routes', () => {
    api.sales('c1', { from: '2026-12-01T05:00:00.000Z', cursor: 'x', limit: 20 }).subscribe();
    const s = http.expectOne((x) => x.method === 'GET' && x.url.endsWith('/customers/c1/sales'));
    expect(s.request.params.get('from')).toBe('2026-12-01T05:00:00.000Z');
    expect(s.request.params.get('cursor')).toBe('x');
    expect(s.request.params.get('limit')).toBe('20');
    expect(s.request.params.has('to')).toBe(false);
    s.flush({ data: [], next_cursor: null });

    api.stats('c1').subscribe();
    http.expectOne(match('GET', '/customers/c1/stats')).flush({});
    api.exportData('c1').subscribe();
    http.expectOne(match('GET', '/customers/c1/export')).flush({});
    api.get('c1').subscribe();
    http.expectOne(match('GET', '/customers/c1')).flush({});
  });

  it('anonymize: POST without body, with the override token when given', () => {
    api.anonymize('c1', { overrideToken: 'tok' }).subscribe();
    const r = http.expectOne(match('POST', '/customers/c1/anonymize'));
    expect(r.request.headers.get('X-Override-Token')).toBe('tok');
    expect(r.request.body).toBeNull();
    r.flush({});
  });

  it('CUSTOMER_DUPLICATE exposes existing_id through ApiError.extra', async () => {
    const p = firstValueFrom(api.create({ id: '1', full_name: 'Ana' })).catch((e) => e);
    http
      .expectOne(match('POST', '/customers'))
      .flush(
        { status: 409, code: 'CUSTOMER_DUPLICATE', field: 'document', existing_id: 'c-existing' },
        { status: 409, statusText: 'Conflict' },
      );
    const e = (await p) as ApiError;
    expect(e.code).toBe('CUSTOMER_DUPLICATE');
    expect(e.extra<string>('existing_id')).toBe('c-existing');
  });
});
