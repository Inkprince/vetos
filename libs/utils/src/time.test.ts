import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  ageFromDob,
  availableSlots,
  eachDate,
  formatDate,
  formatDateTime,
  formatTime,
  localDate,
  localTime,
  minutesBetween,
  monthGrid,
  overlaps,
  recurrenceDates,
  startOfWeek,
  zonedToUtc,
} from './time';

const SYD = 'Australia/Sydney';

describe('timezone conversion', () => {
  it('handles standard and daylight time', () => {
    expect(zonedToUtc('2026-07-01', '09:00', SYD).toISOString()).toBe('2026-06-30T23:00:00.000Z');
    expect(zonedToUtc('2026-12-01', '09:00', SYD).toISOString()).toBe('2026-11-30T22:00:00.000Z');
  });

  it('survives the daylight-saving change days', () => {
    expect(zonedToUtc('2026-10-04', '09:00', SYD).toISOString()).toBe('2026-10-03T22:00:00.000Z');
    expect(zonedToUtc('2026-04-05', '09:00', SYD).toISOString()).toBe('2026-04-04T23:00:00.000Z');
  });

  it('round-trips through local date and time', () => {
    const t = zonedToUtc('2026-11-30', '16:45', 'Australia/Perth');
    expect([localDate(t, 'Australia/Perth'), localTime(t, 'Australia/Perth')]).toEqual([
      '2026-11-30',
      '16:45',
    ]);
  });

  it('rejects nonsense', () => expect(() => zonedToUtc('x', '09:00', SYD)).toThrow(RangeError));
});

describe('calendar arithmetic', () => {
  it('clamps month ends', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2027-12-31', 2)).toBe('2028-02-29');
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
  });

  it('starts weeks on Monday', () => {
    expect(startOfWeek('2026-11-29')).toBe('2026-11-23');
    expect(startOfWeek('2026-11-30')).toBe('2026-11-30');
  });

  it('builds a six-week grid', () => {
    const grid = monthGrid('2026-11-30');
    expect(grid).toHaveLength(42);
    expect(grid[0]).toBe('2026-10-26');
  });

  it('enumerates and shifts dates', () => {
    expect(eachDate('2026-02-27', '2026-03-01')).toEqual([
      '2026-02-27',
      '2026-02-28',
      '2026-03-01',
    ]);
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
  });

  it('expands recurrences', () => {
    expect(recurrenceDates('2026-01-31', 'month', 1, 3)).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
    ]);
    expect(recurrenceDates('2026-01-01', 'week', 2, 2)).toEqual(['2026-01-01', '2026-01-15']);
    expect(recurrenceDates('2026-01-01', 'day', 3, 2)).toEqual(['2026-01-01', '2026-01-04']);
  });
});

describe('slots', () => {
  const at = (hhmm: string) => zonedToUtc('2026-11-30', hhmm, SYD);

  it('treats touching intervals as free', () => {
    expect(
      overlaps({ start: at('09:00'), end: at('09:30') }, { start: at('09:30'), end: at('10:00') }),
    ).toBe(false);
  });

  it('skips busy and past slots', () => {
    const slots = availableSlots({
      open: [{ start: at('09:00'), end: at('11:00') }],
      busy: [{ start: at('09:30'), end: at('10:00') }],
      durationMinutes: 30,
      stepMinutes: 30,
      notBefore: at('09:15'),
    });
    expect(slots.map((s) => localTime(s.start, SYD))).toEqual(['10:00', '10:30']);
  });
});

describe('display', () => {
  it.each([
    ['2026-11-20', 'Under 1 month'],
    ['2026-10-30', '1 month'],
    ['2025-06-30', '17 months'],
    ['2020-12-01', '5 years'],
    ['2027-01-01', 'Unborn'],
  ])('age for %s', (dob, expected) => expect(ageFromDob(dob, '2026-11-30')).toBe(expected));

  it('formats dates in the clinic zone', () => {
    const t = zonedToUtc('2026-11-30', '16:45', SYD);
    expect(formatDate('2026-11-30')).toBe('30 Nov 2026');
    expect(formatDate(t, SYD)).toBe('30 Nov 2026');
    expect(formatTime(t, SYD)).toMatch(/4:45/);
    expect(formatDateTime(t, SYD)).toMatch(/Mon/);
    expect(minutesBetween(t, new Date(t.getTime() + 90_000))).toBe(2);
  });
});
