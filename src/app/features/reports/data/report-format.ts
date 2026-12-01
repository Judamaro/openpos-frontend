// SPDX-License-Identifier: AGPL-3.0-or-later
import { DATE_DIMENSIONS } from './report-models';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})/;

/**
 * Label of a dimension value: calendar days (`day`/`week`/`month`) are formatted without any timezone shift
 * (they are business days, not instants); entities show their `<dim>_name`, falling back to the id.
 */
export function dimensionLabel(
  dimension: string,
  row: Record<string, string | number | null>,
  locale: string,
): string {
  const value = row[dimension];
  if (DATE_DIMENSIONS.includes(dimension)) {
    const m = typeof value === 'string' ? DATE_RE.exec(value) : null;
    if (!m) return String(value ?? '');
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    const opts: Intl.DateTimeFormatOptions =
      dimension === 'month'
        ? { month: 'long', year: 'numeric', timeZone: 'UTC' }
        : { dateStyle: 'medium', timeZone: 'UTC' };
    return new Intl.DateTimeFormat(locale, opts).format(d);
  }
  const name = row[`${dimension}_name`];
  return String(name ?? value ?? '');
}
