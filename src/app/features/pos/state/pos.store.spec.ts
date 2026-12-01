// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { Observable, defer, of, throwError } from 'rxjs';
import { ApiError } from '@core/api/problem';
import { OverrideService } from '@core/override/override.service';
import { BusinessSettingsLoader } from '@core/settings/business-settings.loader';
import { CurrentCashSessionStore } from '@shared/cash/current-cash-session.store';
import { Sale } from '@shared/sales/sale.models';
import { SalesApi } from '@shared/sales/sales.api';
import { PosApi } from '../data/pos.api';
import { PosStore } from './pos.store';

const sale = (over: Partial<Sale> = {}): Sale =>
  ({
    id: 's1',
    status: 'DRAFT',
    version: 1,
    currency: 'COP',
    total: '11900.0000',
    lines: [],
    ...over,
  }) as Sale;

/** OverrideService.run double: runs fn, and on a 403 asks "the supervisor" and runs fn again with a token. */
class FakeOverride {
  run<T>(fn: (token?: string) => Observable<T>): Observable<T> {
    return defer(() => fn()).pipe(
      (source) =>
        new Observable<T>((sub) => {
          source.subscribe({
            next: (v) => sub.next(v),
            complete: () => sub.complete(),
            error: (e: unknown) => {
              if (e instanceof ApiError && e.status === 403) fn('sup-token').subscribe(sub);
              else sub.error(e);
            },
          });
        }),
    );
  }
}

describe('PosStore', () => {
  let store: PosStore;
  let sales: Record<string, ReturnType<typeof vi.fn>>;
  let pos: Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    sessionStorage.clear();
    sales = {
      create: vi.fn(() => of(sale())),
      get: vi.fn(() => of(sale({ version: 7 }))),
      addLine: vi.fn((_id: string, v: number) => of(sale({ version: v + 1 }))),
      complete: vi.fn(),
      updateLine: vi.fn(),
    };
    pos = { lookup: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        PosStore,
        { provide: SalesApi, useValue: sales },
        { provide: PosApi, useValue: pos },
        { provide: OverrideService, useClass: FakeOverride },
        { provide: MessageService, useValue: { add: vi.fn() } },
        { provide: TranslocoService, useValue: { translate: (k: string) => k } },
        { provide: CurrentCashSessionStore, useValue: { refresh: vi.fn() } },
        { provide: BusinessSettingsLoader, useValue: { applyCurrency: vi.fn() } },
      ],
    });
    store = TestBed.inject(PosStore);
  });

  const variant = { id: 'v1' } as never;

  it('creates the draft lazily with the first line (client id + Idempotency-Key) and adds with its version', async () => {
    expect(store.sale()).toBeNull();
    await store.addVariant(variant);
    expect(sales['create']).toHaveBeenCalledTimes(1);
    const [body, key] = sales['create'].mock.calls[0];
    expect(body.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(typeof key).toBe('string');
    expect(sales['addLine'].mock.calls[0][1]).toBe(1);
    expect(store.sale()?.version).toBe(2);
    expect(sessionStorage.getItem('openpos.pos.sale')).toBe('s1');
  });

  it('two scans in a row are serialized: the second uses the version returned by the first', async () => {
    pos['lookup'].mockReturnValue(
      of({ variant: { id: 'v1', sell_by: 'UNIT' }, embedded_quantity: null, embedded_price: null }),
    );
    const [a, b] = await Promise.all([
      store.addCode('7702004003508'),
      store.addCode('7702004003508'),
    ]);
    expect(a.kind).toBe('added');
    expect(b.kind).toBe('added');
    expect(sales['create']).toHaveBeenCalledTimes(1);
    expect(sales['addLine'].mock.calls.map((c) => c[1])).toEqual([1, 2]);
    // No embedded weight/price: added by variant id (the backend's PAN filter rejects some valid EAN-13 codes).
    expect(sales['addLine'].mock.calls[0][2]).toEqual({ variant_id: 'v1' });
  });

  it('a barcode with an embedded weight is added by code so the backend applies it', async () => {
    pos['lookup'].mockReturnValue(
      of({
        variant: { id: 'v2', sell_by: 'WEIGHT' },
        embedded_quantity: '0.750',
        embedded_price: null,
      }),
    );
    const r = await store.addCode('2000123007509');
    expect(r.kind).toBe('added');
    expect(sales['addLine'].mock.calls[0][2]).toEqual({ code: '2000123007509' });
  });

  it('an unknown code does not create a draft', async () => {
    pos['lookup'].mockReturnValue(
      throwError(() => new ApiError({ status: 404, code: 'CODE_NOT_FOUND' })),
    );
    const r = await store.addCode('000000');
    expect(r.kind).toBe('notFound');
    expect(sales['create']).not.toHaveBeenCalled();
  });

  it('a WEIGHT product without embedded quantity asks for the weight instead of adding', async () => {
    pos['lookup'].mockReturnValue(
      of({
        variant: { id: 'v2', sell_by: 'WEIGHT' },
        embedded_quantity: null,
        embedded_price: null,
      }),
    );
    const r = await store.addCode('2000001');
    expect(r.kind).toBe('prompt');
    expect(sales['addLine']).not.toHaveBeenCalled();
  });

  it('complete: the supervisor-override retry reuses the SAME Idempotency-Key and If-Match', async () => {
    await store.addVariant(variant);
    sales['complete']
      .mockReturnValueOnce(throwError(() => new ApiError({ status: 403, code: 'FORBIDDEN' })))
      .mockReturnValueOnce(of(sale({ status: 'COMPLETED', ticket_number: 'T-1' })));
    const done = await store.complete({ payments: [] });
    expect(done.ticket_number).toBe('T-1');
    const [first, second] = sales['complete'].mock.calls;
    expect(first[3]).toBe(second[3]); // same Idempotency-Key
    expect(first[1]).toBe(second[1]); // same version
    expect(first[4]).toEqual({ overrideToken: undefined });
    expect(second[4]).toEqual({ overrideToken: 'sup-token' });
    expect(store.sale()).toBeNull();
    expect(store.completed()?.id).toBe('s1');
  });

  it('complete: the key survives a network failure (outcome unknown) and is renewed after a 4xx', async () => {
    await store.addVariant(variant);
    sales['complete'].mockReturnValue(throwError(() => new ApiError({ status: 0 })));
    await expect(store.complete({ payments: [] })).rejects.toBeDefined();
    await expect(store.complete({ payments: [] })).rejects.toBeDefined();
    expect(sales['complete'].mock.calls[1][3]).toBe(sales['complete'].mock.calls[0][3]);

    sales['complete'].mockReturnValue(
      throwError(() => new ApiError({ status: 422, code: 'PAYMENT_INSUFFICIENT' })),
    );
    await expect(store.complete({ payments: [] })).rejects.toBeDefined();
    await expect(store.complete({ payments: [] })).rejects.toBeDefined();
    const keys = sales['complete'].mock.calls.map((c) => c[3]);
    expect(keys[2]).toBe(keys[0]); // the 422 itself still used the old key
    expect(keys[3]).not.toBe(keys[2]); // renewed after the definite answer
  });

  it('a changed payload gets a new key (otherwise IDEMPOTENCY_CONFLICT)', async () => {
    await store.addVariant(variant);
    sales['complete'].mockReturnValue(throwError(() => new ApiError({ status: 0 })));
    await expect(store.complete({ payments: [] })).rejects.toBeDefined();
    await expect(
      store.complete({ payments: [{ id: 'p', method_id: 'm', amount: '1.0000' }] }),
    ).rejects.toBeDefined();
    expect(sales['complete'].mock.calls[1][3]).not.toBe(sales['complete'].mock.calls[0][3]);
  });

  it('price change goes through the override flow and keeps If-Match', async () => {
    await store.addVariant(variant);
    const line = { id: 'l1' } as never;
    sales['updateLine']
      .mockReturnValueOnce(throwError(() => new ApiError({ status: 403, code: 'FORBIDDEN' })))
      .mockReturnValueOnce(of(sale({ version: 3 })));
    await store.setPrice(line, '900');
    expect(sales['updateLine'].mock.calls[0][4]).toEqual({ overrideToken: undefined });
    expect(sales['updateLine'].mock.calls[1][4]).toEqual({ overrideToken: 'sup-token' });
    expect(sales['updateLine'].mock.calls[1][3]).toEqual({ unit_price: '900.0000' });
  });

  it('restores an in-progress DRAFT from sessionStorage and drops anything else', async () => {
    sessionStorage.setItem('openpos.pos.sale', 's1');
    await store.restore();
    expect(store.sale()?.version).toBe(7);

    const other = TestBed.inject(PosStore);
    other.reset();
    sales['get'].mockReturnValue(of(sale({ status: 'COMPLETED' })));
    sessionStorage.setItem('openpos.pos.sale', 's1');
    await other.restore();
    expect(other.sale()).toBeNull();
    expect(sessionStorage.getItem('openpos.pos.sale')).toBeNull();
  });
});
