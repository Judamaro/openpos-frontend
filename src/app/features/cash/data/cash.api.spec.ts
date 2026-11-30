// SPDX-License-Identifier: AGPL-3.0-or-later
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { firstValueFrom } from 'rxjs';
import { HTTP_INTERCEPTORS_CHAIN } from '@core/http';
import { OverrideService } from '@core/override/override.service';
import { PermissionCatalog } from '@core/override/sensitive-permissions';
import { CashApi } from './cash.api';
import { RecordMovementRequest } from './models';

const MOVEMENT: RecordMovementRequest = {
  id: 'm1',
  type: 'OUT',
  amount: '10000.0000',
  reason_code: 'SUPPLIER_PAYMENT',
  note: null,
};

describe('cash api', () => {
  let http: HttpTestingController;
  let api: CashApi;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors(HTTP_INTERCEPTORS_CHAIN)),
        provideHttpClientTesting(),
        { provide: Router, useValue: { navigateByUrl: vi.fn(), url: '/cash' } },
        { provide: MessageService, useValue: { add: vi.fn() } },
        {
          provide: TranslocoService,
          useValue: { getActiveLang: () => 'es', translate: (k: string) => k },
        },
        { provide: PermissionCatalog, useValue: { isSensitive: vi.fn().mockResolvedValue(true) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    api = TestBed.inject(CashApi);
  });
  afterEach(() => http.verify());

  const match = (path: string) => (r: { url: string }) => r.url.endsWith(path);

  it('open: POST /cash-sessions with Idempotency-Key, client id and money as strings', () => {
    api
      .openSession(
        {
          id: 's1',
          register_id: 'r1',
          opening_float: '50000.0000',
          opening_breakdown: null,
          note: null,
        },
        'k-open',
      )
      .subscribe();
    const r = http.expectOne(match('/cash-sessions'));
    expect(r.request.method).toBe('POST');
    expect(r.request.headers.get('Idempotency-Key')).toBe('k-open');
    expect(r.request.body.opening_float).toBe('50000.0000');
    expect(r.request.body.id).toBe('s1');
    r.flush({});
  });

  it('movement: POST /cash-sessions/{id}/movements with Idempotency-Key', () => {
    api.recordMovement('s1', MOVEMENT, 'k-mv').subscribe();
    const r = http.expectOne(match('/cash-sessions/s1/movements'));
    expect(r.request.method).toBe('POST');
    expect(r.request.headers.get('Idempotency-Key')).toBe('k-mv');
    expect(r.request.headers.has('X-Override-Token')).toBe(false);
    expect(r.request.body.amount).toBe('10000.0000');
    r.flush({});
  });

  it('reverse: POST /cash-movements/{id}/reverse with Idempotency-Key and the note', () => {
    api.reverseMovement('m1', 'oops', 'k-rev', 'tok').subscribe();
    const r = http.expectOne(match('/cash-movements/m1/reverse'));
    expect(r.request.headers.get('Idempotency-Key')).toBe('k-rev');
    expect(r.request.headers.get('X-Override-Token')).toBe('tok');
    expect(r.request.body).toEqual({ note: 'oops' });
    r.flush({});
  });

  it('closing calls take neither If-Match nor Idempotency-Key (the backend serializes them)', () => {
    api.startClosing('s1').subscribe();
    const a = http.expectOne(match('/cash-sessions/s1/start-closing'));
    expect(a.request.method).toBe('POST');
    expect(a.request.headers.has('If-Match')).toBe(false);
    expect(a.request.headers.has('Idempotency-Key')).toBe(false);
    a.flush({});

    api
      .declare('s1', {
        counted_cash: null,
        breakdown: [{ value: '50000.0000', count: 2 }],
        method_counts: [{ method_id: 'card', amount: '1000.0000' }],
        float_left: '20000.0000',
      })
      .subscribe();
    const d = http.expectOne(match('/cash-sessions/s1/declare'));
    expect(d.request.body.breakdown).toEqual([{ value: '50000.0000', count: 2 }]);
    expect(d.request.body.float_left).toBe('20000.0000');
    d.flush({});

    api.close('s1', 'nota', 'sup').subscribe();
    const c = http.expectOne(match('/cash-sessions/s1/close'));
    expect(c.request.body).toEqual({ note: 'nota' });
    expect(c.request.headers.get('X-Override-Token')).toBe('sup');
    c.flush({});

    api.cancelClosing('s1').subscribe();
    http.expectOne(match('/cash-sessions/s1/cancel-closing')).flush({});
  });

  it('z report: JSON by default, PDF with Accept: application/pdf as a blob', () => {
    api.zReport('s1').subscribe();
    const j = http.expectOne(match('/cash-sessions/s1/z-report'));
    expect(j.request.headers.get('Accept')).not.toBe('application/pdf');
    j.flush({});

    api.zReportPdf('s1').subscribe();
    const p = http.expectOne(match('/cash-sessions/s1/z-report'));
    expect(p.request.headers.get('Accept')).toBe('application/pdf');
    expect(p.request.responseType).toBe('blob');
    p.flush(new Blob(['%PDF']));
  });

  it('denominations, payment methods and registers unwrap `data` and map the filters', async () => {
    const d = firstValueFrom(api.denominations('COP'));
    http
      .expectOne(match('/currencies/COP/denominations'))
      .flush({ data: [{ currency_code: 'COP', value: '50000.0000', kind: 'BILL' }] });
    expect((await d)[0].value).toBe('50000.0000');

    api.paymentMethods('b1').subscribe();
    const m = http.expectOne(match('/payment-methods'));
    expect(m.request.params.get('active')).toBe('true');
    expect(m.request.params.get('branch_id')).toBe('b1');
    m.flush({ data: [] });

    api.registers('b1').subscribe();
    const r = http.expectOne(match('/registers'));
    expect(r.request.params.get('branch_id')).toBe('b1');
    r.flush({ data: [] });
  });

  it('override retry (movement approval) reuses the SAME Idempotency-Key and adds the token', async () => {
    const overrides = TestBed.inject(OverrideService);
    const request = vi.spyOn(overrides, 'request').mockResolvedValue('sup-token');
    const key = 'stable-key';
    const result = firstValueFrom(
      overrides.run((token) => api.recordMovement('s1', MOVEMENT, key, token), {
        permission: 'cash.movement.approve',
      }),
    );

    const first = http.expectOne(match('/cash-sessions/s1/movements'));
    expect(first.request.headers.get('Idempotency-Key')).toBe(key);
    expect(first.request.headers.has('X-Override-Token')).toBe(false);
    first.flush(
      { status: 403, code: 'CASH_MOVEMENT_APPROVAL_REQUIRED' },
      { status: 403, statusText: 'Forbidden' },
    );

    const second = await vi.waitFor(() => http.expectOne(match('/cash-sessions/s1/movements')), {
      timeout: 2000,
    });
    expect(request).toHaveBeenCalledWith('cash.movement.approve', undefined);
    expect(second.request.headers.get('Idempotency-Key')).toBe(key);
    expect(second.request.headers.get('X-Override-Token')).toBe('sup-token');
    second.flush({ id: 'm1' });
    expect(await result).toEqual({ id: 'm1' });
  });

  it('override for the closing difference maps DIFFERENCE_APPROVAL_REQUIRED to cash.difference.approve', async () => {
    const overrides = TestBed.inject(OverrideService);
    const request = vi.spyOn(overrides, 'request').mockResolvedValue('sup');
    const result = firstValueFrom(overrides.run((token) => api.close('s1', 'faltante', token), {}));
    http
      .expectOne(match('/cash-sessions/s1/close'))
      .flush(
        { status: 403, code: 'DIFFERENCE_APPROVAL_REQUIRED' },
        { status: 403, statusText: 'Forbidden' },
      );
    const second = await vi.waitFor(() => http.expectOne(match('/cash-sessions/s1/close')), {
      timeout: 2000,
    });
    expect(request).toHaveBeenCalledWith('cash.difference.approve', undefined);
    expect(second.request.headers.get('X-Override-Token')).toBe('sup');
    second.flush({ id: 's1' });
    await result;
  });
});
