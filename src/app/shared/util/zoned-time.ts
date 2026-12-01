// SPDX-License-Identifier: AGPL-3.0-or-later

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Offset (ms) of `timeZone` from UTC at the instant `utcMs` (positive east of Greenwich). */
function zoneOffsetMs(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'));
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/**
 * The UTC instant (ISO 8601, `Z`) at which the calendar day `date` (`YYYY-MM-DD`) starts in `timeZone`,
 * shifted by `addDays` days. Returns null for malformed input.
 *
 * @example zonedDayStartIso('2026-12-01', 'America/Bogota') // '2026-12-01T05:00:00.000Z'
 */
export function zonedDayStartIso(date: string, timeZone: string, addDays = 0): string | null {
  const m = DATE_RE.exec(date);
  if (!m) return null;
  const localMidnight = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + addDays);
  // Two passes converge across DST transitions.
  let utc = localMidnight - zoneOffsetMs(localMidnight, timeZone);
  utc = localMidnight - zoneOffsetMs(utc, timeZone);
  return new Date(utc).toISOString();
}

/** `YYYY-MM-DD` of a Date as seen in the local (browser) calendar, for `<input type="date">` / p-datepicker values. */
export function toDateInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Calendar day (`YYYY-MM-DD`) of the instant `now` as seen in `timeZone` (the business "today"). */
export function dayInZone(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** `YYYY-MM-DD` shifted by `days` calendar days (pure calendar arithmetic, no timezone involved). Null for malformed input. */
export function addDaysIso(date: string, days: number): string | null {
  const m = DATE_RE.exec(date);
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days))
    .toISOString()
    .slice(0, 10);
}

/** Number of calendar days from `from` to `to`, both included (1 for the same day). Null for malformed input. */
export function inclusiveDays(from: string, to: string): number | null {
  const a = DATE_RE.exec(from);
  const b = DATE_RE.exec(to);
  if (!a || !b) return null;
  const ms = (m: RegExpExecArray) => Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Math.round((ms(b) - ms(a)) / 86_400_000) + 1;
}
