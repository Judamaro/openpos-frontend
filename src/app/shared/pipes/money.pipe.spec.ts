// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { BusinessSettingsStore } from '@core/settings/business-settings.store';
import { MoneyPipe, formatMoney } from './money.pipe';

describe('money', () => {
  it('COP has no decimals (backend sends 4 decimals)', () => {
    const out = formatMoney('11900.0000', 'COP', 0, 'es-CO');
    expect(out).toMatch(/11\.900/);
    expect(out).not.toMatch(/[.,]\d{2}$/);
    expect(out).toContain('$');
  });

  it('USD has 2 decimals', () => {
    const out = formatMoney('1234.5000', 'USD', 2, 'en-US');
    expect(out).toBe('$1,234.50');
  });

  it('rounds half up without going through a double', () => {
    expect(formatMoney('0.125', 'USD', 2, 'en-US')).toBe('$0.13');
    expect(formatMoney('11900.5', 'COP', 0, 'es-CO')).toMatch(/11\.901/);
  });

  it('returns empty for null / invalid', () => {
    expect(formatMoney(null, 'COP', 0, 'es-CO')).toBe('');
    expect(formatMoney('abc', 'COP', 0, 'es-CO')).toBe('');
  });

  it('pipe uses business settings by default and accepts overrides', () => {
    const pipe = TestBed.runInInjectionContext(() => new MoneyPipe());
    expect(pipe.transform('11900.0000')).toMatch(/11\.900/);
    TestBed.inject(BusinessSettingsStore).apply({
      currency: 'USD',
      minorUnits: 2,
      locale: 'en-US',
    });
    expect(pipe.transform('5.0000')).toBe('$5.00');
    expect(pipe.transform('5.0000', 'COP', 0)).toMatch(/5/);
  });
});
