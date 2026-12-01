// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, signal } from '@angular/core';

/**
 * Business-level formatting settings (currency, timezone, locale). Defaults match a Colombian install;
 * F2 loads the real values from `GET /settings/business` after login.
 */
@Injectable({ providedIn: 'root' })
export class BusinessSettingsStore {
  readonly currency = signal('COP');
  readonly minorUnits = signal(0);
  readonly locale = signal('es-CO');
  readonly timezone = signal('America/Bogota');
  readonly pricesIncludeTax = signal(true);
  /** Whether a discount needs a reason from the catalog (backend default: true). */
  readonly requireDiscountReason = signal(true);

  apply(
    s: Partial<{
      currency: string;
      minorUnits: number;
      locale: string;
      timezone: string;
      pricesIncludeTax: boolean;
      requireDiscountReason: boolean;
    }>,
  ): void {
    if (s.currency !== undefined) this.currency.set(s.currency);
    if (s.minorUnits !== undefined) this.minorUnits.set(s.minorUnits);
    if (s.locale !== undefined) this.locale.set(s.locale);
    if (s.timezone !== undefined) this.timezone.set(s.timezone);
    if (s.pricesIncludeTax !== undefined) this.pricesIncludeTax.set(s.pricesIncludeTax);
    if (s.requireDiscountReason !== undefined)
      this.requireDiscountReason.set(s.requireDiscountReason);
  }
}
