// SPDX-License-Identifier: AGPL-3.0-or-later
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { firstValueFrom } from 'rxjs';
import { HTTP_INTERCEPTORS_CHAIN } from '@core/http';
import { SalesApi } from './sales.api';

describe('sales api', () => {
  let http: HttpTestingController;
  let api: SalesApi;
  const match = (path: string) => (r: { urlWithParams: string }) => r.urlWithParams.endsWith(path);

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors(HTTP_INTERCEPTORS_CHAIN)),
        provideHttpClientTesting(),
        { provide: Router, useValue: { navigateByUrl: vi.fn(), url: '/pos' } },
        { provide: MessageService, useValue: { add: vi.fn() } },
        {
          provide: TranslocoService,
          useValue: { getActiveLang: () => 'es', translate: (k: string) => k },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    api = TestBed.inject(SalesApi);
  });
  afterEach(() => http.verify());

  it('create: POST /sales with the client id and an Idempotency-Key, no If-Match', () => {
    api.create({ id: 'sale-1', customer_id: null }, 'ik-create').subscribe();
    const r = http.expectOne(match('/sales'));
    expect(r.request.method).toBe('POST');
    expect(r.request.headers.get('Idempotency-Key')).toBe('ik-create');
    expect(r.request.headers.has('If-Match')).toBe(false);
    expect(r.request.body).toEqual({ id: 'sale-1', customer_id: null });
    r.flush({});
  });

  it('add line: POST with If-Match; quantity and unit_price are decimal STRINGS ([QuantityString]/[MoneyString])', () => {
    api
      .addLine('s1', 4, { variant_id: 'v1', quantity: '2.000', unit_price: '1500.0000' })
      .subscribe();
    const r = http.expectOne(match('/sales/s1/lines'));
    expect(r.request.method).toBe('POST');
    expect(r.request.headers.get('If-Match')).toBe('"4"');
    expect(r.request.headers.has('Idempotency-Key')).toBe(false);
    expect(typeof r.request.body.quantity).toBe('string');
    expect(typeof r.request.body.unit_price).toBe('string');
    r.flush({});
  });

  it('add line by scanned code sends only `code`', () => {
    api.addLine('s1', 1, { code: '7702004003508' }).subscribe();
    const r = http.expectOne(match('/sales/s1/lines'));
    expect(r.request.body).toEqual({ code: '7702004003508' });
    r.flush({});
  });

  it('update line: PATCH with If-Match, override token header, string decimals', () => {
    api
      .updateLine(
        's1',
        'l1',
        5,
        { quantity: '3.000', unit_price: '900.0000', note: null },
        { overrideToken: 'sup' },
      )
      .subscribe();
    const r = http.expectOne(match('/sales/s1/lines/l1'));
    expect(r.request.method).toBe('PATCH');
    expect(r.request.headers.get('If-Match')).toBe('"5"');
    expect(r.request.headers.get('X-Override-Token')).toBe('sup');
    expect(typeof r.request.body.quantity).toBe('string');
    expect(typeof r.request.body.unit_price).toBe('string');
    r.flush({});
  });

  it('remove line: DELETE with If-Match', () => {
    api.removeLine('s1', 'l1', 6).subscribe();
    const r = http.expectOne(match('/sales/s1/lines/l1'));
    expect(r.request.method).toBe('DELETE');
    expect(r.request.headers.get('If-Match')).toBe('"6"');
    r.flush({});
  });

  it('discounts: PUT/DELETE on line and document with If-Match; `value` is a string for PERCENT and AMOUNT', () => {
    api
      .setLineDiscount('s1', 'l1', 7, { type: 'PERCENT', value: '10.00', reason_code: 'PROMOTION' })
      .subscribe();
    const a = http.expectOne(match('/sales/s1/lines/l1/discount'));
    expect(a.request.method).toBe('PUT');
    expect(a.request.headers.get('If-Match')).toBe('"7"');
    expect(a.request.body).toEqual({ type: 'PERCENT', value: '10.00', reason_code: 'PROMOTION' });
    expect(typeof a.request.body.value).toBe('string');
    a.flush({});

    api
      .setDocumentDiscount(
        's1',
        8,
        { type: 'AMOUNT', value: '500.0000', reason_code: null },
        { overrideToken: 'tok' },
      )
      .subscribe();
    const b = http.expectOne(match('/sales/s1/discount'));
    expect(b.request.method).toBe('PUT');
    expect(b.request.headers.get('X-Override-Token')).toBe('tok');
    expect(typeof b.request.body.value).toBe('string');
    b.flush({});

    api.clearLineDiscount('s1', 'l1', 9).subscribe();
    const c = http.expectOne(match('/sales/s1/lines/l1/discount'));
    expect(c.request.method).toBe('DELETE');
    expect(c.request.headers.get('If-Match')).toBe('"9"');
    c.flush({});

    api.clearDocumentDiscount('s1', 10).subscribe();
    const d = http.expectOne(match('/sales/s1/discount'));
    expect(d.request.method).toBe('DELETE');
    expect(d.request.headers.get('If-Match')).toBe('"10"');
    d.flush({});
  });

  it('customer and discard: POST with If-Match', () => {
    api.setCustomer('s1', 2, 'c1').subscribe();
    const a = http.expectOne(match('/sales/s1/customer'));
    expect(a.request.headers.get('If-Match')).toBe('"2"');
    expect(a.request.body).toEqual({ customer_id: 'c1' });
    a.flush({});
    api.discard('s1', 3).subscribe();
    const b = http.expectOne(match('/sales/s1/discard'));
    expect(b.request.method).toBe('POST');
    expect(b.request.headers.get('If-Match')).toBe('"3"');
    b.flush({});
  });

  it('complete: If-Match + Idempotency-Key, payment amounts and tendered_amount are STRINGS', () => {
    api
      .complete(
        's1',
        11,
        {
          payments: [
            { id: 'p1', method_id: 'cash', amount: '11900.0000', tendered_amount: '20000.0000' },
            { id: 'p2', method_id: 'card', amount: '100.0000', reference: 'AB1234' },
          ],
          print: true,
        },
        'ik-complete',
        { overrideToken: 'tok' },
      )
      .subscribe();
    const r = http.expectOne(match('/sales/s1/complete'));
    expect(r.request.method).toBe('POST');
    expect(r.request.headers.get('If-Match')).toBe('"11"');
    expect(r.request.headers.get('Idempotency-Key')).toBe('ik-complete');
    expect(r.request.headers.get('X-Override-Token')).toBe('tok');
    for (const p of r.request.body.payments) {
      expect(typeof p.amount).toBe('string');
      if (p.tendered_amount !== undefined) expect(typeof p.tendered_amount).toBe('string');
    }
    expect(r.request.body.print).toBe(true);
    r.flush({});
  });

  it('void: Idempotency-Key and no If-Match; receipt, reprint and print-status routes', () => {
    api.void('s1', { reason_code: 'TYPING_ERROR', note: null }, 'ik-void').subscribe();
    const v = http.expectOne(match('/sales/s1/void'));
    expect(v.request.headers.get('Idempotency-Key')).toBe('ik-void');
    expect(v.request.headers.has('If-Match')).toBe(false);
    v.flush({});

    api.receipt('s1').subscribe();
    const r = http.expectOne(match('/sales/s1/receipt?format=json'));
    expect(r.request.method).toBe('GET');
    r.flush({});

    api.reprint('s1').subscribe();
    const p = http.expectOne(match('/sales/s1/reprint?format=json'));
    expect(p.request.method).toBe('POST');
    p.flush({});

    api.printStatus('s1', { status: 'FAILED', error: 'no paper' }).subscribe();
    const s = http.expectOne(match('/sales/s1/print-status'));
    expect(s.request.body).toEqual({ status: 'FAILED', error: 'no paper' });
    s.flush({});
  });

  it('void with a supervisor token: X-Override-Token + same Idempotency-Key, body is reason_code/note only', () => {
    api
      .void('s1', { reason_code: 'OTHER', note: 'x' }, 'ik-1', { overrideToken: 'tok' })
      .subscribe();
    const v = http.expectOne(match('/sales/s1/void'));
    expect(v.request.method).toBe('POST');
    expect(v.request.headers.get('X-Override-Token')).toBe('tok');
    expect(v.request.headers.get('Idempotency-Key')).toBe('ik-1');
    expect(v.request.body).toEqual({ reason_code: 'OTHER', note: 'x' });
    v.flush({});
  });

  it('search: GET /sales with the query params as plain text and cursor page back', async () => {
    const p = firstValueFrom(
      api.search({ ticket_number: 'A-1', total: '10000.50', limit: 25, cursor: 'c' }),
    );
    const r = http.expectOne((x) => x.url.endsWith('/sales') && x.method === 'GET');
    expect(r.request.params.get('ticket_number')).toBe('A-1');
    expect(r.request.params.get('total')).toBe('10000.50');
    expect(r.request.params.get('limit')).toBe('25');
    expect(r.request.params.get('cursor')).toBe('c');
    r.flush({ data: [], next_cursor: null });
    expect((await p).next_cursor).toBeNull();
  });

  it('reasons unwrap `data`; pricing preview posts string decimals', async () => {
    const d = firstValueFrom(api.discountReasons());
    http
      .expectOne(match('/discount-reasons'))
      .flush({ data: [{ code: 'X', name: 'x', is_active: true }] });
    expect((await d)[0].code).toBe('X');

    api
      .previewPricing({
        lines: [{ variant_id: 'v1', unit_price: '1000.0000', quantity: '1.000' }],
      })
      .subscribe();
    const r = http.expectOne(match('/pricing/preview'));
    expect(typeof r.request.body.lines[0].unit_price).toBe('string');
    expect(typeof r.request.body.lines[0].quantity).toBe('string');
    r.flush({});
  });

  it('layaway (PAG-03): start, payments and cancel send If-Match and an Idempotency-Key', () => {
    const payments = [{ id: 'p1', method_id: 'm1', amount: '3000.0000' }];
    api.startLayaway('s1', 3, { payments, expires_at: null }, 'ik-start').subscribe();
    const start = http.expectOne(match('/sales/s1/layaway'));
    expect(start.request.method).toBe('POST');
    expect(start.request.headers.get('If-Match')).toBe('"3"');
    expect(start.request.headers.get('Idempotency-Key')).toBe('ik-start');
    expect(start.request.body).toEqual({ payments, expires_at: null });
    start.flush({});

    api.addLayawayPayments('s1', 4, payments, 'ik-pay').subscribe();
    const pay = http.expectOne(match('/sales/s1/payments'));
    expect(pay.request.headers.get('If-Match')).toBe('"4"');
    expect(pay.request.headers.get('Idempotency-Key')).toBe('ik-pay');
    expect(pay.request.body).toEqual({ payments });
    pay.flush({});

    api.cancelLayaway('s1', 5, { reason: 'x' }, 'ik-cancel').subscribe();
    const cancel = http.expectOne(match('/sales/s1/cancel-layaway'));
    expect(cancel.request.headers.get('If-Match')).toBe('"5"');
    expect(cancel.request.headers.get('Idempotency-Key')).toBe('ik-cancel');
    expect(cancel.request.body).toEqual({ reason: 'x' });
    cancel.flush({});
  });

  it('sales settings: GET, and PATCH with the percent as a decimal string', () => {
    api.settings().subscribe();
    http.expectOne(match('/settings/sales')).flush({});
    api.saveSettings({ layaway_min_deposit_percent: '25.00', layaway_days: 45 }).subscribe();
    const r = http.expectOne(match('/settings/sales'));
    expect(r.request.method).toBe('PATCH');
    expect(r.request.body).toEqual({ layaway_min_deposit_percent: '25.00', layaway_days: 45 });
    r.flush({});
  });
});
