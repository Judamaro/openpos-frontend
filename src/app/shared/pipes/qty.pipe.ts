// SPDX-License-Identifier: AGPL-3.0-or-later
import { Pipe, PipeTransform, inject } from '@angular/core';
import { BusinessSettingsStore } from '@core/settings/business-settings.store';
import { parseDecimal } from '@shared/util/decimal';

/** Quantity (up to 3 decimals, trailing zeros trimmed): `"2.000"` -> `2`, `"0.350"` -> `0,35`. */
@Pipe({ name: 'qty' })
export class QtyPipe implements PipeTransform {
  private readonly settings = inject(BusinessSettingsStore);

  transform(value: string | null | undefined, maxDecimals = 3): string {
    const big = parseDecimal(value);
    if (!big) return '';
    return new Intl.NumberFormat(this.settings.locale(), {
      minimumFractionDigits: 0,
      maximumFractionDigits: maxDecimals,
    }).format(big.round(maxDecimals, 1).toFixed(maxDecimals) as unknown as number);
  }
}
