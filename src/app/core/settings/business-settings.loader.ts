// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, effect, inject, untracked } from '@angular/core';
import { firstValueFrom, map } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { AuthStore } from '@core/auth/auth.store';
import { BusinessSettingsStore } from './business-settings.store';
import { BusinessSettings, CurrencyInfo } from './business-settings.models';

/**
 * Keeps `BusinessSettingsStore` (currency, minor units, locale, timezone) in sync with the backend.
 *
 * - When a session starts and the user has `settings.business.read`, loads `GET /settings/business`.
 * - Users WITHOUT that permission (cashiers) keep the defaults until a feature that knows the currency calls
 *   `applyCurrency(code)`: cash sessions (`/cash-sessions/*`) and sales (`/sales/*`) both carry `currency`
 *   in their payload. `GET /currencies` (any authenticated user) provides the minor units. No other endpoint
 *   exposes the base currency to a user without `settings.business.read`.
 */
@Injectable({ providedIn: 'root' })
export class BusinessSettingsLoader {
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthStore);
  private readonly store = inject(BusinessSettingsStore);
  private currencies: Promise<CurrencyInfo[]> | null = null;
  private loadedFor: string | null = null;

  constructor() {
    effect(() => {
      const user = this.auth.user();
      const canRead = this.auth.hasPermission('settings.business.read');
      untracked(() => {
        if (!user) {
          this.loadedFor = null;
          return;
        }
        if (canRead && this.loadedFor !== user.id) {
          this.loadedFor = user.id;
          void this.reload().catch(() => (this.loadedFor = null));
        }
      });
    });
  }

  /** Fetches the business settings and applies them to the store. */
  async reload(): Promise<BusinessSettings> {
    const s = await firstValueFrom(
      this.api.get<BusinessSettings>('/settings/business', { skipErrorToast: true }),
    );
    await this.applySettings(s);
    return s;
  }

  /** Applies already-loaded settings (e.g. after a PATCH) resolving the currency minor units. */
  async applySettings(s: BusinessSettings): Promise<void> {
    this.store.apply({
      locale: s.locale,
      timezone: s.timezone,
      pricesIncludeTax: s.prices_include_tax,
      requireDiscountReason: s.require_discount_reason,
    });
    await this.applyCurrency(s.base_currency);
  }

  /** Sets currency code + minor units (from the cached `GET /currencies`). */
  async applyCurrency(code: string): Promise<void> {
    let list: CurrencyInfo[] = [];
    try {
      list = await this.loadCurrencies();
    } catch {
      /* offline: keep the code, minor units stay as they were */
    }
    const info = list.find((c) => c.code === code);
    this.store.apply({ currency: code, ...(info ? { minorUnits: info.minor_units } : {}) });
  }

  loadCurrencies(): Promise<CurrencyInfo[]> {
    this.currencies ??= firstValueFrom(
      this.api
        .get<{ data: CurrencyInfo[] }>('/currencies', { skipErrorToast: true })
        .pipe(map((r) => r.data)),
    ).catch((e) => {
      this.currencies = null;
      throw e;
    });
    return this.currencies;
  }
}
