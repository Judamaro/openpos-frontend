// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { Observable, defer, of, throwError } from 'rxjs';
import { ApiError } from '@core/api/problem';
import { AuthStore } from '@core/auth/auth.store';
import { OverrideService } from '@core/override/override.service';
import { BusinessSettingsLoader } from '@core/settings/business-settings.loader';
import { CurrentCashSessionStore } from '@shared/cash/current-cash-session.store';
import { Sale, SaleLine } from '@shared/sales/sale.models';
import { SalesApi } from '@shared/sales/sales.api';
import { PosApi } from '../data/pos.api';
import { FINAL_CUSTOMER_ID, PosStore, canRestoreLine } from './pos.store';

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
      startLayaway: vi.fn(),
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
        { provide: AuthStore, useValue: { user: () => ({ id: 'u1' }) } },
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
    expect(sales['addLine'].mock.calls[0][2]).toEqual({ code: '7702004003508' });
  });

  describe('a scan that fails', () => {
    const found = {
      variant: { id: 'v1', sell_by: 'UNIT', track_stock: true, stock_available: null },
      embedded_quantity: null,
      embedded_price: null,
    };
    const offline = () => throwError(() => new ApiError({ status: 0 }));

    it('hands over its code, so the page can offer to retry it', async () => {
      pos['lookup'].mockReturnValue(offline());
      const r = await store.addCode('7701');
      expect(r).toMatchObject({ kind: 'failed', code: '7701' });
      expect(TestBed.inject(MessageService).add).not.toHaveBeenCalled();
    });

    it('counts as added when only the answer was lost: a retry would charge it twice', async () => {
      pos['lookup'].mockReturnValue(of(found));
      sales['addLine'].mockReturnValue(offline());
      sales['get'].mockReturnValue(
        of(sale({ version: 2, lines: [{ id: 'l1', variant_id: 'v1' } as SaleLine] })),
      );
      const r = await store.addCode('7701');
      expect(r.kind).toBe('added');
      expect(store.selectedLineId()).toBe('l1');
      expect(store.checkedStock()['v1']).toBeDefined();
    });

    it('is not taken as added when the sale did not change', async () => {
      pos['lookup'].mockReturnValue(of(found));
      sales['addLine'].mockReturnValue(offline());
      sales['get'].mockReturnValue(of(sale({ version: 1 })));
      expect((await store.addCode('7701')).kind).toBe('failed');
    });
  });

  it('a sale brought back has its last product selected, for + and -', async () => {
    sessionStorage.setItem('openpos.pos.sale', 's1');
    const lines = [{ id: 'l1' }, { id: 'l2' }, { id: 'm1', is_modifier: true }] as SaleLine[];
    sales['get'].mockReturnValue(of(sale({ lines })));
    await store.restore();
    expect(store.selectedLineId()).toBe('l2');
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

  describe('modifiers (CAT-05)', () => {
    const groups = [
      {
        id: 'g1',
        name: 'Término',
        min_select: 1,
        max_select: 1,
        status: 'ACTIVE',
        version: 1,
        options: [
          {
            id: 'o1',
            name: 'Medio',
            price_delta: '0.0000',
            consumes_variant_id: null,
            consumes_quantity: null,
            sort_order: 1,
            status: 'ACTIVE',
          },
        ],
      },
    ];

    it('a scanned product with modifier groups asks for them before adding', async () => {
      pos['lookup'].mockReturnValue(
        of({
          variant: { id: 'v3', sell_by: 'UNIT', modifier_groups: groups },
          embedded_quantity: null,
          embedded_price: null,
        }),
      );
      const r = await store.addCode('7701');
      expect(r).toMatchObject({ kind: 'modifiers', code: '7701' });
      expect(sales['create']).not.toHaveBeenCalled();
    });

    it('adds the scanned code again with the options picked', async () => {
      pos['lookup'].mockReturnValue(
        of({
          variant: { id: 'v3', sell_by: 'UNIT', modifier_groups: groups },
          embedded_quantity: null,
          embedded_price: null,
        }),
      );
      const r = await store.addCode('7701', ['o1']);
      expect(r.kind).toBe('added');
      expect(sales['addLine'].mock.calls[0][2]).toEqual({ code: '7701', modifiers: ['o1'] });
    });

    it('does not add a scanned code that now resolves to another product', async () => {
      pos['lookup'].mockReturnValue(
        of({
          variant: { id: 'other', sell_by: 'UNIT' },
          embedded_quantity: null,
          embedded_price: null,
        }),
      );
      const r = await store.addCode('7701', [], undefined, 'v3');
      expect(r.kind).toBe('failed');
      expect(sales['addLine']).not.toHaveBeenCalled();
    });

    it('rejects a reassigned code before asking for a weight', async () => {
      pos['lookup'].mockReturnValue(
        of({
          variant: { id: 'other', sell_by: 'WEIGHT' },
          embedded_quantity: null,
          embedded_price: null,
        }),
      );
      const r = await store.addCode('7701', [], undefined, 'v3');
      expect(r.kind).toBe('failed');
    });

    it('asks for a fresh scan when the confirmed product now needs a weight', async () => {
      pos['lookup'].mockReturnValue(
        of({
          variant: { id: 'v3', sell_by: 'WEIGHT' },
          embedded_quantity: null,
          embedded_price: null,
        }),
      );
      const r = await store.addCode('7701', ['o1'], undefined, 'v3');
      expect(r.kind).toBe('failed');
      expect(sales['addLine']).not.toHaveBeenCalled();
    });

    it('adds a picked variant with its weight and options', async () => {
      await store.addVariant(variant, '0.5', ['o1']);
      expect(sales['addLine'].mock.calls[0][2]).toEqual({
        variant_id: 'v1',
        quantity: '0.500',
        modifiers: ['o1'],
      });
    });

    it('does not add the choice when the sale on screen changed while the picker was open', async () => {
      await store.addVariant(variant, undefined, ['o1'], () => false);
      expect(sales['addLine']).not.toHaveBeenCalled();
      expect(sales['create']).not.toHaveBeenCalled();
    });

    it('does not count modifier sub-lines as items', () => {
      store.sale.set(
        sale({
          lines: [
            { id: 'a', sell_by: 'UNIT', quantity: '2.000' },
            { id: 'm', sell_by: 'UNIT', quantity: '2.000', is_modifier: true, parent_line_id: 'a' },
          ] as Sale['lines'],
        }),
      );
      expect(store.itemCount()).toBe(2);
    });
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
    sales['get'].mockReturnValue(of(sale({ version: 2 }))); // read back: still the same draft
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
    sales['get'].mockReturnValue(of(sale({ version: 2 }))); // read back: still the same draft
    sales['complete'].mockReturnValue(throwError(() => new ApiError({ status: 0 })));
    await expect(store.complete({ payments: [] })).rejects.toBeDefined();
    await expect(
      store.complete({ payments: [{ id: 'p', method_id: 'm', amount: '1.0000' }] }),
    ).rejects.toBeDefined();
    expect(sales['complete'].mock.calls[1][3]).not.toBe(sales['complete'].mock.calls[0][3]);
  });

  it('complete: an uncertain charge is read back and hands over its ticket when it went through', async () => {
    await store.addVariant(variant);
    sales['complete'].mockReturnValue(throwError(() => new ApiError({ status: 0 })));
    sales['get'].mockReturnValue(of(sale({ status: 'COMPLETED', ticket_number: 'T-9' })));
    await expect(store.complete({ payments: [] })).rejects.toBeDefined();
    expect(store.sale()).toBeNull();
    expect(store.completed()?.ticket_number).toBe('T-9');
    expect(sessionStorage.getItem('openpos.pos.sale')).toBeNull();
  });

  it('complete: an uncertain charge that did not go through keeps the draft', async () => {
    await store.addVariant(variant);
    sales['complete'].mockReturnValue(throwError(() => new ApiError({ status: 503 })));
    sales['get'].mockReturnValue(of(sale({ version: 2 })));
    await expect(store.complete({ payments: [] })).rejects.toBeDefined();
    expect(store.sale()?.id).toBe('s1');
    expect(store.completed()).toBeNull();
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
    expect(other.completed()?.status).toBe('COMPLETED'); // charged, answer lost: its ticket comes up
  });

  describe('park, resume and split (POS-02/05)', () => {
    const line = { id: 'l1', quantity: '2.000', sell_by: 'UNIT' } as never;

    it('parks with If-Match and the trimmed label, then clears the screen', async () => {
      sales['park'] = vi.fn(() => of(sale({ status: 'PARKED' })));
      await store.addVariant(variant);
      expect(await store.park('  Mesa 4 ')).toBe(true);
      expect(sales['park']).toHaveBeenCalledWith('s1', 2, 'Mesa 4');
      expect(store.sale()).toBeNull();
      expect(sessionStorage.getItem('openpos.pos.sale')).toBeNull();
    });

    it('keeps the sale when parking fails', async () => {
      sales['park'] = vi.fn(() =>
        throwError(() => new ApiError({ status: 422, code: 'PARKED_LIMIT_EXCEEDED' })),
      );
      await store.addVariant(variant);
      expect(await store.park(null)).toBe(false);
      expect(store.sale()?.id).toBe('s1');
    });

    it('resumes with the version read just before, only with no sale on screen', async () => {
      sales['get'] = vi.fn(() => of(sale({ id: 'p1', status: 'PARKED', version: 4 })));
      sales['resume'] = vi.fn(() => of(sale({ id: 'p1', version: 5 })));
      expect(await store.resume('p1')).toBe(true);
      expect(sales['resume']).toHaveBeenCalledWith('p1', 4);
      expect(store.sale()?.id).toBe('p1');
      expect(await store.resume('p2')).toBe(false);
      expect(sales['resume']).toHaveBeenCalledTimes(1);
    });

    it('splits, shows the first part and moves to the next draft after each one', async () => {
      const parts = [sale({ id: 'c1', lines: [line] }), sale({ id: 'c2', lines: [line] })];
      sales['split'] = vi.fn(() => of(parts));
      await store.addVariant(variant);
      const req = { parts: [{ lines: [{ line_id: 'l1', quantity: '1.000' }] }] };
      await store.split(req);
      const key = (sales['split'].mock.calls[0] as unknown[])[3];
      expect(sales['split']).toHaveBeenCalledWith('s1', 2, req, key);
      expect(store.sale()?.id).toBe('c1');
      expect(store.splitInfo()).toEqual({ part: 1, total: 2 });

      // c1 charged: newSale shows c2 (c1 is no longer a draft).
      sales['get'] = vi.fn((id: string) =>
        of(sale({ id, status: id === 'c1' ? 'COMPLETED' : 'DRAFT' })),
      );
      await store.newSale();
      expect(store.sale()?.id).toBe('c2');
      expect(store.splitInfo()).toEqual({ part: 2, total: 2 });

      // c2 charged too: the split ends.
      sales['get'] = vi.fn((id: string) => of(sale({ id, status: 'COMPLETED' })));
      await store.newSale();
      expect(store.sale()).toBeNull();
      expect(store.splitParts()).toEqual([]);
      expect(sessionStorage.getItem('openpos.pos.split')).toBeNull();
    });

    it('adopts a resumed sale whose answer was lost only if this attempt resumed it', async () => {
      const offline = () => throwError(() => new ApiError({ status: 0, code: 'NETWORK' }));
      sales['resume'] = vi.fn(offline);
      sales['get'] = vi
        .fn()
        .mockReturnValueOnce(of(sale({ id: 'p1', status: 'PARKED', version: 4 })))
        .mockReturnValueOnce(of(sale({ id: 'p1', version: 5, cashier_id: 'u1' })));
      expect(await store.resume('p1')).toBe(true);
      expect(store.sale()?.id).toBe('p1');

      store.reset();
      sales['get'] = vi
        .fn()
        .mockReturnValueOnce(of(sale({ id: 'p2', status: 'PARKED', version: 4 })))
        .mockReturnValueOnce(of(sale({ id: 'p2', version: 5, cashier_id: 'other' })));
      expect(await store.resume('p2')).toBe(false);
      expect(store.sale()).toBeNull();
    });

    it('keeps a split whose next bill cannot be read for now, and retries', async () => {
      sessionStorage.setItem('openpos.pos.split', JSON.stringify(['c1', 'c2']));
      const s = TestBed.inject(PosStore);
      s.splitParts.set(['c1', 'c2']);
      sales['get'] = vi.fn((id: string) =>
        id === 'c1'
          ? of(sale({ id, status: 'COMPLETED' }))
          : throwError(() => new ApiError({ status: 503, code: 'UNAVAILABLE' })),
      );
      await s.restore(); // no draft stored: goes to the next bill
      expect(s.sale()).toBeNull();
      expect(s.splitStalled()).toBe(true);
      expect(s.splitParts()).toEqual(['c1', 'c2']);
      expect(sessionStorage.getItem('openpos.pos.split')).not.toBeNull();

      sales['get'] = vi.fn((id: string) =>
        of(sale({ id, status: id === 'c1' ? 'COMPLETED' : 'DRAFT' })),
      );
      await s.retrySplit();
      expect(s.sale()?.id).toBe('c2');
      expect(s.splitStalled()).toBe(false);
    });

    it('ends the split when the unread bills are gone for good', async () => {
      store.splitParts.set(['c1']);
      sales['get'] = vi.fn(() =>
        throwError(() => new ApiError({ status: 404, code: 'NOT_FOUND' })),
      );
      await store.restore();
      expect(store.splitParts()).toEqual([]);
    });

    it('keeps the split when a bill is unreadable for another reason than being gone', async () => {
      store.splitParts.set(['c1']);
      sales['get'] = vi.fn(() =>
        throwError(() => new ApiError({ status: 403, code: 'FORBIDDEN' })),
      );
      await store.restore();
      expect(store.splitParts()).toEqual(['c1']);
      expect(store.splitStalled()).toBe(true);
    });

    it('moves on to the next bill when the stored one is no longer a draft or cannot be read', async () => {
      store.splitParts.set(['c1', 'c2']);
      sessionStorage.setItem('openpos.pos.sale', 'c1');
      sales['get'] = vi.fn((id: string) =>
        of(sale({ id, status: id === 'c1' ? 'COMPLETED' : 'DRAFT' })),
      );
      await store.restore();
      expect(store.sale()?.id).toBe('c2');

      const other = TestBed.inject(PosStore);
      other.reset();
      sessionStorage.setItem('openpos.pos.sale', 'p1');
      sales['get'] = vi.fn((id: string) =>
        id === 'p1'
          ? throwError(() => new ApiError({ status: 503, code: 'UNAVAILABLE' }))
          : of(sale({ id, status: id === 'c1' ? 'COMPLETED' : 'DRAFT' })),
      );
      await other.restore();
      expect(other.sale()?.id).toBe('c2');
    });

    it('does not displace a sale started while the restore was reading', async () => {
      sessionStorage.setItem('openpos.pos.sale', 'old');
      sales['get'] = vi.fn(() => of(sale({ id: 'old', status: 'SPLIT', split_into: ['c1'] })));
      const adding = store.addVariant(variant);
      await store.restore();
      await adding;
      expect(store.sale()?.id).toBe('s1');
      expect(sales['get']).not.toHaveBeenCalled();
    });

    it('does not apply input entered before a restore put another bill on screen', async () => {
      store.splitParts.set(['c1']);
      sales['get'] = vi.fn((id: string) => of(sale({ id })));
      const restoring = store.restore();
      const scanned = store.addVariant(variant); // entered while the cart was still empty
      await restoring;
      expect(await scanned).toBe(false);
      expect(store.sale()?.id).toBe('c1');
      expect(sales['addLine']).not.toHaveBeenCalled();
      expect(await store.addVariant(variant)).toBe(true); // entered with c1 on screen
      expect(sales['addLine']).toHaveBeenCalledWith('c1', 1, { variant_id: 'v1' });
    });

    it('does not apply input entered before the sale on screen was cleared', async () => {
      sales['park'] = vi.fn(() => of(sale({ status: 'PARKED' })));
      await store.addVariant(variant);
      sales['create'].mockClear();
      const parking = store.park(null);
      const scanned = store.addVariant(variant); // entered while s1 was still shown
      expect(await parking).toBe(true);
      expect(await scanned).toBe(false);
      expect(sales['create']).not.toHaveBeenCalled();
      expect(store.sale()).toBeNull();
    });

    it('keeps applying successive input to the draft it creates', async () => {
      const first = store.addVariant(variant);
      const second = store.addVariant(variant);
      expect(await first).toBe(true);
      expect(await second).toBe(true);
      expect(sales['create']).toHaveBeenCalledTimes(1);
      expect(sales['addLine']).toHaveBeenCalledTimes(2);
    });

    it('takes up the bills of a parent that was split while its answer was lost', async () => {
      sessionStorage.setItem('openpos.pos.sale', 's1');
      sales['get'] = vi.fn((id: string) =>
        of(
          id === 's1'
            ? sale({ id, status: 'SPLIT', split_into: ['c1', 'c2'] })
            : sale({ id, lines: [line] }),
        ),
      );
      await store.restore();
      await store.retrySplit(); // waits for the queued hand-over
      expect(store.splitParts()).toEqual(['c1', 'c2']);
      expect(store.sale()?.id).toBe('c1');
    });

    it('does not start a split while another one has bills pending', async () => {
      sales['split'] = vi.fn(() => of([sale({ id: 'c1' }), sale({ id: 'c2' })]));
      await store.addVariant(variant);
      store.splitParts.set(['x1', 'x2']);
      await expect(store.split({ parts: [] })).rejects.toThrow();
      expect(sales['split']).not.toHaveBeenCalled();
    });

    it('keeps the split key while the outcome is unknown and renews it for other parts', async () => {
      sales['split'] = vi
        .fn()
        .mockReturnValueOnce(throwError(() => new ApiError({ status: 0, code: 'NETWORK' })))
        .mockReturnValueOnce(throwError(() => new ApiError({ status: 0, code: 'NETWORK' })))
        .mockReturnValue(of([sale({ id: 'c1' }), sale({ id: 'c2' })]));
      await store.addVariant(variant);
      const a = { parts: [{ lines: [{ line_id: 'l1', quantity: '1.000' }] }] };
      const b = { parts: [{ lines: [{ line_id: 'l1', quantity: '2.000' }] }] };
      await expect(store.split(a)).rejects.toBeTruthy();
      await expect(store.split(a)).rejects.toBeTruthy();
      await store.split(b);
      const keys = sales['split'].mock.calls.map((c: unknown[]) => c[3]);
      expect(keys[0]).toBe(keys[1]);
      expect(keys[2]).not.toBe(keys[1]);
    });
  });

  describe('layaway (PAG-03)', () => {
    const deposit = {
      payments: [{ id: 'p', method_id: 'm', amount: '3000.0000' }],
      expires_at: null,
    };

    it('starts with If-Match, clears the screen and shows the deposit receipt', async () => {
      await store.addVariant(variant);
      sales['startLayaway'].mockReturnValue(
        of(sale({ status: 'PARTIALLY_PAID', layaway_balance: '8900.0000', version: 3 })),
      );
      const started = await store.startLayaway(deposit);
      expect(started.status).toBe('PARTIALLY_PAID');
      const [id, version, body, key] = sales['startLayaway'].mock.calls[0];
      expect([id, version, body]).toEqual(['s1', 2, deposit]);
      expect(typeof key).toBe('string');
      expect(store.sale()).toBeNull();
      expect(store.completed()?.status).toBe('PARTIALLY_PAID');
      expect(sessionStorage.getItem('openpos.pos.sale')).toBeNull();
    });

    it('keeps the key while the outcome is unknown, renews it after a definite answer', async () => {
      await store.addVariant(variant);
      sales['get'].mockReturnValue(of(sale({ version: 2 }))); // read back: still the same draft
      sales['startLayaway'].mockReturnValue(throwError(() => new ApiError({ status: 503 })));
      await expect(store.startLayaway(deposit)).rejects.toBeDefined();
      await expect(store.startLayaway(deposit)).rejects.toBeDefined();
      sales['startLayaway'].mockReturnValue(
        throwError(() => new ApiError({ status: 422, code: 'DEPOSIT_TOO_LOW' })),
      );
      await expect(store.startLayaway(deposit)).rejects.toBeDefined();
      await expect(store.startLayaway(deposit)).rejects.toBeDefined();
      const keys = sales['startLayaway'].mock.calls.map((c) => c[3]);
      expect(keys[1]).toBe(keys[0]);
      expect(keys[2]).toBe(keys[0]);
      expect(keys[3]).not.toBe(keys[2]);
      expect(store.sale()?.id).toBe('s1'); // still on screen
    });
    it('a stored draft found as a layaway (deposit answer lost) hands over its receipt', async () => {
      sessionStorage.setItem('openpos.pos.sale', 's1');
      sales['get'].mockReturnValue(of(sale({ status: 'PARTIALLY_PAID', version: 3 })));
      await store.restore();
      expect(store.sale()).toBeNull();
      expect(store.completed()?.status).toBe('PARTIALLY_PAID');
      expect(sessionStorage.getItem('openpos.pos.sale')).toBeNull();
    });

    it('a stored id of another kind of sale is dropped without a receipt', async () => {
      sessionStorage.setItem('openpos.pos.sale', 's1');
      sales['get'].mockReturnValue(of(sale({ status: 'DISCARDED' })));
      await store.restore();
      expect(store.completed()).toBeNull();
    });
    it('reads the sale back after an uncertain deposit and hands over its receipt when it went through', async () => {
      await store.addVariant(variant);
      sales['startLayaway'].mockReturnValue(throwError(() => new ApiError({ status: 0 })));
      sales['get'].mockReturnValue(of(sale({ status: 'PARTIALLY_PAID', version: 3 })));
      await expect(store.startLayaway(deposit)).rejects.toBeDefined();
      expect(store.sale()).toBeNull();
      expect(store.completed()?.status).toBe('PARTIALLY_PAID');
    });

    it('keeps the draft after an uncertain deposit that did not go through', async () => {
      await store.addVariant(variant);
      sales['startLayaway'].mockReturnValue(throwError(() => new ApiError({ status: 503 })));
      sales['get'].mockReturnValue(of(sale({ version: 2 })));
      await expect(store.startLayaway(deposit)).rejects.toBeDefined();
      expect(store.sale()?.id).toBe('s1');
      expect(store.completed()).toBeNull();
    });
    it('an uncertain deposit whose read-back also fails keeps the sale and the key for the retry', async () => {
      await store.addVariant(variant);
      sales['startLayaway'].mockReturnValue(throwError(() => new ApiError({ status: 0 })));
      sales['get'].mockReturnValue(throwError(() => new ApiError({ status: 0 })));
      await expect(store.startLayaway(deposit)).rejects.toBeDefined();
      expect(store.sale()?.id).toBe('s1');
      expect(sessionStorage.getItem('openpos.pos.sale')).toBe('s1');

      sales['startLayaway'].mockReturnValue(of(sale({ status: 'PARTIALLY_PAID', version: 3 })));
      await store.startLayaway(deposit);
      const [first, second] = sales['startLayaway'].mock.calls;
      expect(second[3]).toBe(first[3]); // same Idempotency-Key
      expect(second[1]).toBe(first[1]); // same If-Match
      expect(store.completed()?.status).toBe('PARTIALLY_PAID');
    });

    it('a sale gone (404) on read-back leaves the screen', async () => {
      await store.addVariant(variant);
      sales['startLayaway'].mockReturnValue(throwError(() => new ApiError({ status: 503 })));
      sales['get'].mockReturnValue(throwError(() => new ApiError({ status: 404 })));
      await expect(store.startLayaway(deposit)).rejects.toBeDefined();
      expect(store.sale()).toBeNull();
    });
  });

  describe('undo and customer', () => {
    const removed = {
      id: 'l1',
      variant_id: 'v1',
      quantity: '2.000',
      note: null,
      discount: null,
      unit_price_overridden: false,
    } as SaleLine;

    it('quick steps add up from the quantity of their turn, and never remove the line', async () => {
      const line = (quantity: string) => ({ ...removed, quantity }) as SaleLine;
      sales['addLine'].mockReturnValue(of(sale({ version: 2, lines: [line('1.000')] })));
      sales['updateLine'].mockImplementation((...a: unknown[]) =>
        of(
          sale({
            version: (a[2] as number) + 1,
            lines: [line((a[3] as { quantity: string }).quantity)],
          }),
        ),
      );
      await store.addVariant(variant);
      const shown = store.lines()[0];
      await Promise.all([store.stepLine(shown, 1), store.stepLine(shown, 1)]);
      expect(store.lines()[0].quantity).toBe('3.000');
      await Promise.all([1, 2, 3].map(() => store.stepLine(shown, -1)));
      expect(store.lines()[0].quantity).toBe('1.000');
      expect(sales['updateLine']).toHaveBeenCalledTimes(4);
    });

    it('adds a removed line back with its quantity and modifiers', async () => {
      await store.addVariant(variant);
      await store.restoreLine(
        removed,
        [{ modifier_option_id: 'o1' } as SaleLine],
        store.onScreen(),
      );
      expect(sales['addLine'].mock.calls[1]).toEqual([
        's1',
        2,
        { variant_id: 'v1', quantity: '2.000', modifiers: ['o1'] },
      ]);
    });

    it('does not add it back to another sale', async () => {
      await store.addVariant(variant);
      const same = store.onScreen();
      store.reset();
      await store.addVariant(variant);
      expect(await store.restoreLine(removed, [], same)).toBe(false);
      expect(sales['addLine']).toHaveBeenCalledTimes(2);
    });

    it('a manual price or a discount is not restored without asking', () => {
      expect(canRestoreLine(removed)).toBe(true);
      expect(canRestoreLine({ ...removed, unit_price_overridden: true })).toBe(false);
      expect(canRestoreLine({ ...removed, discount: {} as SaleLine['discount'] })).toBe(false);
    });

    it('taking the customer off sends the system customer', async () => {
      sales['setCustomer'] = vi.fn(() => of(sale({ version: 3 })));
      await store.addVariant(variant);
      await store.setCustomer(null);
      expect(sales['setCustomer']).toHaveBeenCalledWith('s1', 2, FINAL_CUSTOMER_ID);
    });
  });
});
