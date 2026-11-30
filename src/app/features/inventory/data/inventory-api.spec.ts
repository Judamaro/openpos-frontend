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
import { InventoryApi } from './inventory.api';
import { CreateAdjustmentRequest } from './models';

const BODY: CreateAdjustmentRequest = {
  id: 'a1',
  branch_id: null,
  reason_code: 'DAMAGE',
  note: null,
  lines: [{ variant_id: 'v1', quantity_delta: '-2.000', unit_cost: null }],
  post: true,
};

describe('inventory api', () => {
  let http: HttpTestingController;
  let api: InventoryApi;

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
      ],
    });
    http = TestBed.inject(HttpTestingController);
    api = TestBed.inject(InventoryApi);
  });
  afterEach(() => http.verify());

  const match = (path: string) => (r: { url: string }) => r.url.endsWith(path);

  it('stock: maps branch, low filter, search and cursor', () => {
    api.stock({ branchId: 'b1', low: true, q: ' cola ', cursor: 'c2' }).subscribe();
    const r = http.expectOne(match('/stock'));
    expect(r.request.method).toBe('GET');
    expect(r.request.params.get('branch_id')).toBe('b1');
    expect(r.request.params.get('filter[low]')).toBe('true');
    expect(r.request.params.get('q')).toBe('cola');
    expect(r.request.params.get('cursor')).toBe('c2');
    r.flush({ data: [], next_cursor: null });
  });

  it('stock: omits the low filter when off', () => {
    api.stock({ branchId: null, low: false, q: '', cursor: null }).subscribe();
    const r = http.expectOne(match('/stock'));
    expect(r.request.params.has('filter[low]')).toBe(false);
    expect(r.request.params.has('branch_id')).toBe(false);
    r.flush({ data: [], next_cursor: null });
  });

  it('movements: GET /stock/{variant}/movements with branch and cursor', () => {
    api.movements('v1', 'b1', 'c9').subscribe();
    const r = http.expectOne(match('/stock/v1/movements'));
    expect(r.request.params.get('branch_id')).toBe('b1');
    expect(r.request.params.get('cursor')).toBe('c9');
    r.flush({ data: [], next_cursor: null });
  });

  it('threshold: PATCH with the stock level version in If-Match; null clears the override', () => {
    api.setThreshold('v1', 'b1', null, 7).subscribe();
    const r = http.expectOne((x) => x.url.endsWith('/stock/v1/threshold'));
    expect(r.request.method).toBe('PATCH');
    expect(r.request.headers.get('If-Match')).toBe('"7"');
    expect(r.request.params.get('branch_id')).toBe('b1');
    expect(r.request.body).toEqual({ low_stock_threshold: null });
    r.flush({});
  });

  it('threshold: sends the quantity as a string', () => {
    api.setThreshold('v1', null, '5.000', 1).subscribe();
    const r = http.expectOne(match('/stock/v1/threshold'));
    expect(r.request.body).toEqual({ low_stock_threshold: '5.000' });
    r.flush({});
  });

  it('create adjustment: POST with Idempotency-Key and the client id', () => {
    api.createAdjustment(BODY, 'key-1').subscribe();
    const r = http.expectOne(match('/stock-adjustments'));
    expect(r.request.method).toBe('POST');
    expect(r.request.headers.get('Idempotency-Key')).toBe('key-1');
    expect(r.request.headers.has('X-Override-Token')).toBe(false);
    expect(r.request.body.id).toBe('a1');
    r.flush({});
  });

  it('post and reverse: POST with Idempotency-Key (and the override token when given)', () => {
    api.postAdjustment('a1', 'k-post', 'tok').subscribe();
    const p = http.expectOne(match('/stock-adjustments/a1/post'));
    expect(p.request.headers.get('Idempotency-Key')).toBe('k-post');
    expect(p.request.headers.get('X-Override-Token')).toBe('tok');
    p.flush({});

    api.reverseAdjustment('a1', 'oops', 'k-rev').subscribe();
    const r = http.expectOne(match('/stock-adjustments/a1/reverse'));
    expect(r.request.headers.get('Idempotency-Key')).toBe('k-rev');
    expect(r.request.body).toEqual({ note: 'oops' });
    r.flush({});
  });

  it('initial stock: multipart `file`, branch and Idempotency-Key', () => {
    const file = new File(['sku,quantity\nA,1\n'], 's.csv', { type: 'text/csv' });
    api.importInitialStock(file, 'b1', 'k-imp').subscribe();
    const r = http.expectOne((x) => x.url.endsWith('/imports/initial-stock'));
    expect(r.request.method).toBe('POST');
    expect(r.request.params.get('branch_id')).toBe('b1');
    expect(r.request.headers.get('Idempotency-Key')).toBe('k-imp');
    expect((r.request.body as FormData).get('file')).toBeInstanceOf(File);
    r.flush({ import_id: 'i', rows: 1, applied: 1 });
  });

  it('settings: PUT with If-Match (0 while nothing is stored)', () => {
    api.updateSettings('750000.0000', 0).subscribe();
    const r = http.expectOne(match('/settings/inventory'));
    expect(r.request.method).toBe('PUT');
    expect(r.request.headers.get('If-Match')).toBe('"0"');
    expect(r.request.body).toEqual({ adjustment_approval_threshold: '750000.0000' });
    r.flush({});
  });

  it('alerts, discrepancies and dismiss/resolve use the expected routes', () => {
    api.alerts('b1', 'ACTIVE', null).subscribe();
    const a = http.expectOne(match('/stock-alerts'));
    expect(a.request.params.get('status')).toBe('ACTIVE');
    a.flush({ data: [], next_cursor: null });

    api.dismissAlert('x').subscribe();
    http.expectOne(match('/stock-alerts/x/dismiss')).flush({});

    api.discrepancies('b1', 'OPEN', null).subscribe();
    const d = http.expectOne(match('/stock-discrepancies'));
    expect(d.request.params.get('status')).toBe('OPEN');
    d.flush({ data: [], next_cursor: null });

    api.resolveDiscrepancy('y', 'ok').subscribe();
    const r = http.expectOne(match('/stock-discrepancies/y/resolve'));
    expect(r.request.body).toEqual({ note: 'ok' });
    r.flush({});
  });

  it('reorder suggestions unwraps data; reasons are fetched once and filtered by is_active', async () => {
    const sug = firstValueFrom(api.reorderSuggestions('b1'));
    http.expectOne(match('/stock/reorder-suggestions')).flush({ data: [{ sku: 'A' }] });
    expect((await sug).length).toBe(1);

    const first = firstValueFrom(api.reasons());
    http.expectOne(match('/adjustment-reasons')).flush({
      data: [
        { code: 'DAMAGE', is_active: true },
        { code: 'OLD', is_active: false },
      ],
    });
    expect((await first).map((r) => r.code)).toEqual(['DAMAGE']);
    await firstValueFrom(api.reasons());
    http.expectNone(match('/adjustment-reasons'));
  });

  it('override retry reuses the SAME Idempotency-Key and adds the token', async () => {
    const overrides = TestBed.inject(OverrideService);
    vi.spyOn(overrides, 'request').mockResolvedValue('sup-token');
    const key = 'stable-key';
    const result = firstValueFrom(
      overrides.run((token) => api.createAdjustment(BODY, key, token), {
        permission: 'inventory.adjust.approve',
      }),
    );

    const first = http.expectOne(match('/stock-adjustments'));
    expect(first.request.headers.get('Idempotency-Key')).toBe(key);
    expect(first.request.headers.has('X-Override-Token')).toBe(false);
    first.flush(
      { status: 403, code: 'ADJUSTMENT_APPROVAL_REQUIRED', value: '900000', threshold: '500000' },
      { status: 403, statusText: 'Forbidden' },
    );

    await vi
      .waitFor(() => http.expectOne(match('/stock-adjustments')), { timeout: 2000 })
      .then((second) => {
        expect(second.request.headers.get('Idempotency-Key')).toBe(key);
        expect(second.request.headers.get('X-Override-Token')).toBe('sup-token');
        second.flush({ id: 'a1' });
      });
    expect(await result).toEqual({ id: 'a1' });
    expect(overrides.request).toHaveBeenCalledWith('inventory.adjust.approve', undefined);
  });
});
