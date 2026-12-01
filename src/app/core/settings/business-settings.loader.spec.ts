// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { BusinessSettingsLoader } from './business-settings.loader';
import { BusinessSettingsStore } from './business-settings.store';

describe('BusinessSettingsLoader', () => {
  const api = { get: vi.fn() };

  beforeEach(() => {
    api.get.mockReset();
    api.get.mockReturnValue(
      of({ data: [{ code: 'USD', name: 'US Dollar', minor_units: 2, symbol: '$' }] }),
    );
    TestBed.configureTestingModule({ providers: [{ provide: ApiClient, useValue: api }] });
  });

  it('applyCurrency resolves minor units from GET /currencies (cashiers without settings.business.read)', async () => {
    await TestBed.inject(BusinessSettingsLoader).applyCurrency('USD');
    const store = TestBed.inject(BusinessSettingsStore);
    expect(store.currency()).toBe('USD');
    expect(store.minorUnits()).toBe(2);
  });

  it('caches the currency catalog', async () => {
    const loader = TestBed.inject(BusinessSettingsLoader);
    await loader.applyCurrency('USD');
    await loader.applyCurrency('USD');
    expect(api.get).toHaveBeenCalledTimes(1);
  });
});
