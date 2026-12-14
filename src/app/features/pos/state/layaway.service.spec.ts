// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { Observable, defer, of, throwError } from 'rxjs';
import { ApiError } from '@core/api/problem';
import { OverrideService } from '@core/override/override.service';
import { Sale } from '@shared/sales/sale.models';
import { SalesApi } from '@shared/sales/sales.api';
import { LayawayService } from './layaway.service';

const layaway = (over: Partial<Sale> = {}): Sale =>
  ({ id: 'l1', status: 'PARTIALLY_PAID', version: 4, ...over }) as Sale;

class FakeOverride {
  readonly permissions: (string | undefined)[] = [];
  run<T>(fn: (token?: string) => Observable<T>, o: { permission?: string } = {}): Observable<T> {
    this.permissions.push(o.permission);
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

describe('LayawayService', () => {
  let service: LayawayService;
  let sales: Record<string, ReturnType<typeof vi.fn>>;
  let override: FakeOverride;
  const payments = [{ id: 'p', method_id: 'm', amount: '1000.0000' }];

  beforeEach(() => {
    sales = { addLayawayPayments: vi.fn(), cancelLayaway: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        LayawayService,
        { provide: SalesApi, useValue: sales },
        { provide: OverrideService, useClass: FakeOverride },
      ],
    });
    service = TestBed.inject(LayawayService);
    override = TestBed.inject(OverrideService) as unknown as FakeOverride;
  });

  it('pays with the version of the layaway and keeps the key while the outcome is unknown', async () => {
    sales['addLayawayPayments']
      .mockReturnValueOnce(throwError(() => new ApiError({ status: 0 })))
      .mockReturnValueOnce(of(layaway({ status: 'COMPLETED', version: 5 })));
    await expect(service.pay(layaway(), payments)).rejects.toBeDefined();
    const done = await service.pay(layaway(), payments);
    expect(done.status).toBe('COMPLETED');
    const [a, b] = sales['addLayawayPayments'].mock.calls;
    expect(a.slice(0, 3)).toEqual(['l1', 4, payments]);
    expect(b[3]).toBe(a[3]);
  });

  it('a new version of the layaway gets a new key', async () => {
    sales['addLayawayPayments'].mockReturnValue(throwError(() => new ApiError({ status: 0 })));
    await expect(service.pay(layaway(), payments)).rejects.toBeDefined();
    await expect(service.pay(layaway({ version: 5 }), payments)).rejects.toBeDefined();
    const [a, b] = sales['addLayawayPayments'].mock.calls;
    expect(b[3]).not.toBe(a[3]);
  });

  it('cancels through the override of sales.layaway.cancel with the same key on the retry', async () => {
    sales['cancelLayaway']
      .mockReturnValueOnce(throwError(() => new ApiError({ status: 403, code: 'FORBIDDEN' })))
      .mockReturnValueOnce(of(layaway({ status: 'CANCELLED' })));
    const body = { reason: 'El cliente desistió' };
    const done = await service.cancel(layaway(), body);
    expect(done.status).toBe('CANCELLED');
    expect(override.permissions).toEqual(['sales.layaway.cancel']);
    const [a, b] = sales['cancelLayaway'].mock.calls;
    expect(a.slice(0, 3)).toEqual(['l1', 4, body]);
    expect(b[3]).toBe(a[3]);
    expect(b[4]).toEqual({ overrideToken: 'sup-token' });
  });

  it('working on another layaway keeps the key of an unresolved payment', async () => {
    sales['addLayawayPayments'].mockReturnValue(throwError(() => new ApiError({ status: 0 })));
    await expect(service.pay(layaway(), payments)).rejects.toBeDefined();
    await expect(service.pay(layaway({ id: 'l2' }), payments)).rejects.toBeDefined();
    await expect(service.pay(layaway(), payments)).rejects.toBeDefined();
    const keys = sales['addLayawayPayments'].mock.calls.map((c) => c[3]);
    expect(keys[2]).toBe(keys[0]);
    expect(keys[1]).not.toBe(keys[0]);
  });
});
