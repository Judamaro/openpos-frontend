// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { ApiError } from '@core/api/problem';
import { OverrideService } from '@core/override/override.service';
import { PermissionCatalog } from '@core/override/sensitive-permissions';
import { ApiClient } from '@core/api/api-client';
import { SalesApi } from '@shared/sales/sales.api';
import { SaleVoidService } from './sale-void.service';

const forbidden = (code: string, detail?: string) => new ApiError({ status: 403, code, detail });
const sale = { id: 's1', status: 'VOIDED' };

describe('SaleVoidService', () => {
  const api = { void: vi.fn() };
  const override = { request: vi.fn() };
  let svc: SaleVoidService;

  beforeEach(() => {
    api.void.mockReset();
    override.request.mockReset();
    TestBed.configureTestingModule({
      providers: [
        { provide: SalesApi, useValue: api },
        { provide: ApiClient, useValue: { get: vi.fn(), post: vi.fn() } },
        { provide: PermissionCatalog, useValue: { isSensitive: () => Promise.resolve(true) } },
      ],
    });
    // Real OverrideService.run, but the dialog (`request`) is faked.
    const real = TestBed.inject(OverrideService);
    vi.spyOn(real, 'request').mockImplementation(override.request);
    svc = TestBed.inject(SaleVoidService);
  });

  it('sends reason and note with an Idempotency-Key and no override token when the user may void', async () => {
    api.void.mockReturnValue(of(sale));
    await svc.void('s1', { reason_code: 'TYPING_ERROR', note: 'oops' });
    const [id, body, key, opts] = api.void.mock.calls[0];
    expect(id).toBe('s1');
    expect(body).toEqual({ reason_code: 'TYPING_ERROR', note: 'oops' });
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(opts.overrideToken).toBeUndefined();
    expect(override.request).not.toHaveBeenCalled();
  });

  it('asks a supervisor on 403 FORBIDDEN (sales.void) and retries with the token and the SAME Idempotency-Key', async () => {
    override.request.mockResolvedValue('tok-1');
    api.void
      .mockReturnValueOnce(throwError(() => forbidden('FORBIDDEN', 'sales.void')))
      .mockReturnValueOnce(of(sale));
    const out = await svc.void('s1', { reason_code: 'OTHER', note: null });
    expect(out).toBe(sale);
    expect(override.request).toHaveBeenCalledWith('sales.void', { sale_id: 's1' });
    const [first, second] = api.void.mock.calls;
    expect(first[3].overrideToken).toBeUndefined();
    expect(second[3].overrideToken).toBe('tok-1');
    expect(second[2]).toBe(first[2]);
  });

  it('VOID_AMOUNT_ABOVE_LIMIT also goes through an override for sales.void', async () => {
    override.request.mockResolvedValue('tok-2');
    api.void
      .mockReturnValueOnce(throwError(() => forbidden('VOID_AMOUNT_ABOVE_LIMIT')))
      .mockReturnValueOnce(of(sale));
    await svc.void('s1', { reason_code: 'OTHER' });
    expect(override.request).toHaveBeenCalledWith('sales.void', { sale_id: 's1' });
  });

  it('SESSION_CLOSED is not override-able: the error reaches the caller', async () => {
    api.void.mockReturnValue(throwError(() => forbidden('SESSION_CLOSED')));
    await expect(svc.void('s1', { reason_code: 'OTHER' })).rejects.toMatchObject({
      code: 'SESSION_CLOSED',
    });
    expect(override.request).not.toHaveBeenCalled();
  });

  it('keeps the key after an unknown outcome (5xx) and renews it after a definite error or success', async () => {
    api.void.mockReturnValue(throwError(() => new ApiError({ status: 503 })));
    await expect(svc.void('s1', { reason_code: 'OTHER' })).rejects.toBeInstanceOf(ApiError);
    api.void.mockReturnValue(
      throwError(() => new ApiError({ status: 409, code: 'SALE_NOT_VOIDABLE' })),
    );
    await expect(svc.void('s1', { reason_code: 'OTHER' })).rejects.toBeInstanceOf(ApiError);
    api.void.mockReturnValue(of(sale));
    await svc.void('s1', { reason_code: 'OTHER' });
    const keys = api.void.mock.calls.map((c) => c[2]);
    expect(keys[1]).toBe(keys[0]); // retry after 503 = same operation
    expect(keys[2]).not.toBe(keys[1]); // new attempt after the 409
  });
});
