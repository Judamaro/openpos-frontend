// SPDX-License-Identifier: AGPL-3.0-or-later
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { HTTP_INTERCEPTORS_CHAIN } from '@core/http';
import { OverrideService } from '@core/override/override.service';
import { PermissionCatalog } from '@core/override/sensitive-permissions';
import { StockCountsApi } from './stock-counts.api';

describe('stock counts api', () => {
  let http: HttpTestingController;
  let api: StockCountsApi;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors(HTTP_INTERCEPTORS_CHAIN)),
        provideHttpClientTesting(),
        { provide: Router, useValue: { navigateByUrl: vi.fn(), url: '/inventory' } },
        { provide: MessageService, useValue: { add: vi.fn() } },
        {
          provide: TranslocoService,
          useValue: { getActiveLang: () => 'es', translate: (k: string) => k },
        },
        { provide: PermissionCatalog, useValue: { isSensitive: vi.fn().mockResolvedValue(true) } },
        OverrideService,
      ],
    });
    http = TestBed.inject(HttpTestingController);
    api = TestBed.inject(StockCountsApi);
  });
  afterEach(() => http.verify());

  const match = (path: string) => (r: { url: string }) => r.url.endsWith(path);

  it('list: GET /stock-counts with branch, status and cursor', () => {
    api.list('b1', 'OPEN', 'c2').subscribe();
    const r = http.expectOne(match('/stock-counts'));
    expect(r.request.params.get('branch_id')).toBe('b1');
    expect(r.request.params.get('status')).toBe('OPEN');
    expect(r.request.params.get('cursor')).toBe('c2');
    r.flush({ data: [], next_cursor: null });
  });

  it('get: sends the difference filter only when asked', () => {
    api.get('k1', { differences: true }).subscribe();
    const r = http.expectOne(match('/stock-counts/k1'));
    expect(r.request.params.get('filter[difference]')).toBe('true');
    r.flush({});
    api.get('k1').subscribe();
    const r2 = http.expectOne(match('/stock-counts/k1'));
    expect(r2.request.params.has('filter[difference]')).toBe(false);
    r2.flush({});
  });

  it('record: PUT the items with the mode and unwraps the updated lines', () => {
    let lines: unknown;
    api.record('k1', 'ADD', [{ code: '7701', quantity: '1.000' }]).subscribe((l) => (lines = l));
    const r = http.expectOne(match('/stock-counts/k1/lines'));
    expect(r.request.method).toBe('PUT');
    expect(r.request.body).toEqual({ mode: 'ADD', items: [{ code: '7701', quantity: '1.000' }] });
    r.flush({ updated: [{ id: 'l1' }] });
    expect(lines).toEqual([{ id: 'l1' }]);
  });

  it('submit sends the uncounted policy with If-Match', () => {
    api.submit('k1', 'ZERO', 3).subscribe();
    const r = http.expectOne(match('/stock-counts/k1/submit'));
    expect(r.request.body).toEqual({ uncounted: 'ZERO' });
    expect(r.request.headers.get('If-Match')).toBe('"3"');
    r.flush({});
  });

  it('post sends If-Match, the Idempotency-Key and the override token', () => {
    api.post('k1', 4, 'key-1', 'tok').subscribe();
    const r = http.expectOne(match('/stock-counts/k1/post'));
    expect(r.request.headers.get('If-Match')).toBe('"4"');
    expect(r.request.headers.get('Idempotency-Key')).toBe('key-1');
    expect(r.request.headers.get('X-Override-Token')).toBe('tok');
    r.flush({});
  });

  it('reopen and cancel send If-Match', () => {
    api.reopen('k1', 5).subscribe();
    const r = http.expectOne(match('/stock-counts/k1/reopen'));
    expect(r.request.headers.get('If-Match')).toBe('"5"');
    r.flush({});
    api.cancel('k1', 6).subscribe();
    const r2 = http.expectOne(match('/stock-counts/k1/cancel'));
    expect(r2.request.headers.get('If-Match')).toBe('"6"');
    r2.flush({});
  });
});
