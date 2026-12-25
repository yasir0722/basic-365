import type { DateKey } from './types';

// Date keys are calendar dates, so day arithmetic runs in UTC to stay clear of
// daylight-saving changes. Only conversion from a real moment uses local time.

const pad = (n: number) => String(n).padStart(2, '0');
const asUtc = (key: DateKey) => new Date(`${key}T00:00:00Z`);

export const dateKey = (d: Date): DateKey =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const timeKey = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function addDays(key: DateKey, days: number): DateKey {
  const d = asUtc(key);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 1 = Monday … 7 = Sunday. */
export const weekday = (key: DateKey) => asUtc(key).getUTCDay() || 7;

export const weekStart = (key: DateKey) => addDays(key, 1 - weekday(key));

export const weekDates = (key: DateKey) => {
  const start = weekStart(key);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
};

/** 1 January is 1; 31 December is 365, or 366 in a leap year. */
export const dayNumber = (key: DateKey) =>
  Math.round((asUtc(key).getTime() - asUtc(`${key.slice(0, 4)}-01-01`).getTime()) / 86_400_000) + 1;

export const daysInYear = (year: number | string) => dayNumber(`${year}-12-31`);

export const isDateKey = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(asUtc(s).getTime()) && addDays(s, 0) === s;

/** A local date and `HH:MM` as a real moment. */
export const toMoment = (date: DateKey, time: string) => new Date(`${date}T${time}:00`);

export const formatDate = (key: DateKey, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(asUtc(key));

export function relativeDay(key: DateKey, today: DateKey): string {
  if (key === today) return 'Today';
  if (key === addDays(today, -1)) return 'Yesterday';
  if (key === addDays(today, 1)) return 'Tomorrow';
  return formatDate(key, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(key.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }),
  });
}

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
