// SPDX-License-Identifier: AGPL-3.0-or-later
import { Pipe, PipeTransform, inject } from '@angular/core';
import { BusinessSettingsStore } from '@core/settings/business-settings.store';
import { parseDecimal } from '@shared/util/decimal';

/** Formats a decimal string as currency. COP has 0 minor units; USD 2 (taken from the business settings unless overridden). */
export function formatMoney(
  value: string | null | undefined,
  currency: string,
  minorUnits: number,
  locale: string,
): string {
  const big = parseDecimal(value);
  if (!big) return '';
  const rounded = big.round(minorUnits, 1).toFixed(minorUnits); // 1 = half-up
  const fmt = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: minorUnits,
    maximumFractionDigits: minorUnits,
  });
  // Intl formats exact decimal strings without going through a double.
  return fmt.format(rounded as unknown as number);
}

@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  private readonly settings = inject(BusinessSettingsStore);

  transform(value: string | null | undefined, currency?: string, minorUnits?: number): string {
    return formatMoney(
      value,
      currency ?? this.settings.currency(),
      minorUnits ?? this.settings.minorUnits(),
      this.settings.locale(),
    );
  }
}
