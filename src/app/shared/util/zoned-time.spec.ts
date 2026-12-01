// SPDX-License-Identifier: AGPL-3.0-or-later
import { addDaysIso, dayInZone, inclusiveDays, toDateInput, zonedDayStartIso } from './zoned-time';

describe('zonedDayStartIso', () => {
  it('Bogota (UTC-5, no DST): midnight is 05:00Z', () => {
    expect(zonedDayStartIso('2026-12-01', 'America/Bogota')).toBe('2026-12-01T05:00:00.000Z');
  });
  it('adds days (exclusive end of a day range)', () => {
    expect(zonedDayStartIso('2026-12-31', 'America/Bogota', 1)).toBe('2027-01-01T05:00:00.000Z');
  });
  it('east of Greenwich the instant falls on the previous UTC day', () => {
    expect(zonedDayStartIso('2026-12-01', 'Asia/Tokyo')).toBe('2026-11-30T15:00:00.000Z');
  });
  it('honours DST (New York summer is UTC-4)', () => {
    expect(zonedDayStartIso('2026-07-01', 'America/New_York')).toBe('2026-07-01T04:00:00.000Z');
  });
  it('rejects malformed input', () => {
    expect(zonedDayStartIso('01/12/2026', 'America/Bogota')).toBeNull();
  });
  it('toDateInput formats the local calendar day', () => {
    expect(toDateInput(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});

describe('calendar helpers', () => {
  it('dayInZone gives the business day of an instant', () => {
    const now = new Date('2026-12-01T03:00:00Z');
    expect(dayInZone('America/Bogota', now)).toBe('2026-11-30');
    expect(dayInZone('UTC', now)).toBe('2026-12-01');
  });

  it('addDaysIso is pure calendar arithmetic', () => {
    expect(addDaysIso('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDaysIso('2024-03-01', -1)).toBe('2024-02-29');
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysIso('nope', 1)).toBeNull();
  });

  it('inclusiveDays counts both ends', () => {
    expect(inclusiveDays('2026-12-01', '2026-12-01')).toBe(1);
    expect(inclusiveDays('2026-12-01', '2026-12-30')).toBe(30);
    expect(inclusiveDays('2026-12-02', '2026-12-01')).toBe(0);
    expect(inclusiveDays('x', '2026-12-01')).toBeNull();
  });
});
