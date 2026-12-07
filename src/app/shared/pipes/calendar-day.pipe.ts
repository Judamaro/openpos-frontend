// SPDX-License-Identifier: AGPL-3.0-or-later
import { Pipe, PipeTransform, inject } from '@angular/core';
import { BusinessSettingsStore } from '@core/settings/business-settings.store';

/**
 * A calendar day (`YYYY-MM-DD`, no time or zone, e.g. an expected delivery date) in the business locale. Unlike
 * `dateTz` it never shifts the day: it is formatted as the same day in UTC.
 */
@Pipe({ name: 'calendarDay' })
export class CalendarDayPipe implements PipeTransform {
  private readonly settings = inject(BusinessSettingsStore);

  transform(value: string | null | undefined): string {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
    const d = new Date(`${value}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat(this.settings.locale(), {
      dateStyle: 'medium',
      timeZone: 'UTC',
    }).format(d);
  }
}
