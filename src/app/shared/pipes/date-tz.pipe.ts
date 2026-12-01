// SPDX-License-Identifier: AGPL-3.0-or-later
import { Pipe, PipeTransform, inject } from '@angular/core';
import { BusinessSettingsStore } from '@core/settings/business-settings.store';

export type DateTzFormat = 'date' | 'time' | 'datetime' | 'datetime-seconds';

const OPTIONS: Record<DateTzFormat, Intl.DateTimeFormatOptions> = {
  date: { dateStyle: 'medium' },
  time: { timeStyle: 'short' },
  datetime: { dateStyle: 'medium', timeStyle: 'short' },
  'datetime-seconds': { dateStyle: 'medium', timeStyle: 'medium' },
};

/** Renders an ISO instant in the business timezone. */
@Pipe({ name: 'dateTz' })
export class DateTzPipe implements PipeTransform {
  private readonly settings = inject(BusinessSettingsStore);

  transform(value: string | Date | null | undefined, format: DateTzFormat = 'datetime'): string {
    if (!value) return '';
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat(this.settings.locale(), {
      ...OPTIONS[format],
      timeZone: this.settings.timezone(),
    }).format(d);
  }
}
