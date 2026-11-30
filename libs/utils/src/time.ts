/** Timezone helpers built on Intl, so clinic-local days are correct across daylight saving. */

const partsFormatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = partsFormatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    partsFormatters.set(timeZone, f);
  }
  return f;
}

export interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function localParts(instant: Date, timeZone: string): LocalParts {
  const get: Record<string, number> = {};
  for (const part of formatter(timeZone).formatToParts(instant)) {
    if (part.type !== 'literal') get[part.type] = Number(part.value);
  }
  return {
    year: get['year'] ?? 0,
    month: get['month'] ?? 0,
    day: get['day'] ?? 0,
    hour: get['hour'] ?? 0,
    minute: get['minute'] ?? 0,
    second: get['second'] ?? 0,
  };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** The calendar date (YYYY-MM-DD) at `instant` in `timeZone`. */
export function localDate(instant: Date, timeZone: string): string {
  const p = localParts(instant, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

export function localTime(instant: Date, timeZone: string): string {
  const p = localParts(instant, timeZone);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

function offsetMs(instant: Date, timeZone: string): number {
  const p = localParts(instant, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/**
 * Converts a clinic-local wall time to an instant. Two passes settle the offset around
 * daylight-saving changes; a wall time inside the spring-forward gap lands just after it.
 */
export function zonedToUtc(date: string, time: string, timeZone: string): Date {
  const naive = Date.parse(`${date}T${time.length === 5 ? `${time}:00` : time}Z`);
  if (Number.isNaN(naive)) throw new RangeError(`Invalid local time ${date} ${time}`);
  const first = naive - offsetMs(new Date(naive), timeZone);
  return new Date(naive - offsetMs(new Date(first), timeZone));
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Adds months, clamping to the last day (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(date: string, months: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday, matching Date#getUTCDay and Postgres EXTRACT(dow). */
export const weekday = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay();

export function startOfWeek(date: string): string {
  return addDays(date, -((weekday(date) + 6) % 7));
}

export function monthGrid(date: string): string[] {
  const first = startOfWeek(`${date.slice(0, 7)}-01`);
  return Array.from({ length: 42 }, (_, i) => addDays(first, i));
}

export function eachDate(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export const minutesBetween = (a: Date, b: Date): number =>
  Math.round((b.getTime() - a.getTime()) / 60_000);

export interface Interval {
  start: Date;
  end: Date;
}

export const overlaps = (a: Interval, b: Interval): boolean => a.start < b.end && b.start < a.end;

export interface SlotOptions {
  open: Interval[];
  busy: Interval[];
  durationMinutes: number;
  stepMinutes: number;
  notBefore?: Date;
}

/** Bookable slots: every step inside an open interval that clears all busy intervals. */
export function availableSlots(o: SlotOptions): Interval[] {
  const slots: Interval[] = [];
  for (const window of o.open) {
    for (
      let t = window.start.getTime();
      t + o.durationMinutes * 60_000 <= window.end.getTime();
      t += o.stepMinutes * 60_000
    ) {
      const slot = { start: new Date(t), end: new Date(t + o.durationMinutes * 60_000) };
      if (o.notBefore && slot.start < o.notBefore) continue;
      if (!o.busy.some((b) => overlaps(slot, b))) slots.push(slot);
    }
  }
  return slots;
}

export type RecurrenceUnit = 'day' | 'week' | 'month';

export function recurrenceDates(
  start: string,
  unit: RecurrenceUnit,
  interval: number,
  count: number,
): string[] {
  return Array.from({ length: count }, (_, i) => {
    if (unit === 'month') return addMonths(start, interval * i);
    return addDays(start, interval * i * (unit === 'week' ? 7 : 1));
  });
}

export function ageFromDob(dob: string, today: string): string {
  const [y1 = 0, m1 = 0, d1 = 0] = dob.split('-').map(Number);
  const [y2 = 0, m2 = 0, d2 = 0] = today.split('-').map(Number);
  let months = (y2 - y1) * 12 + (m2 - m1);
  if (d2 < d1) months -= 1;
  if (months < 0) return 'Unborn';
  if (months < 1) return 'Under 1 month';
  if (months < 24) return `${months} month${months === 1 ? '' : 's'}`;
  return `${Math.floor(months / 12)} years`;
}

export function formatDate(date: string | Date, timeZone = 'UTC', locale = 'en-AU'): string {
  const d =
    typeof date === 'string' ? new Date(date.length === 10 ? `${date}T00:00:00Z` : date) : date;
  const zone = typeof date === 'string' && date.length === 10 ? 'UTC' : timeZone;
  return new Intl.DateTimeFormat(locale, {
    timeZone: zone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatDateTime(date: string | Date, timeZone: string, locale = 'en-AU'): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(date));
}

export function formatTime(date: string | Date, timeZone: string, locale = 'en-AU'): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(date));
}
