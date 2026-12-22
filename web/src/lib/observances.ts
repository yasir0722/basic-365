import { weekday } from './dates';
import type { HijriDate } from './hijri';
import type { CalendarEvent, DateKey, FastType } from './types';

export const FAST_TYPES: Record<FastType, string> = {
  ramadan: 'Ramadan',
  qada: 'Ganti (qada)',
  arafah: 'Arafah',
  tasua: 'Tasua',
  asyura: 'Asyura',
  'ayyamul-bidh': 'Ayyamul Bidh',
  syawal: 'Six days of Syawal',
  'monday-thursday': 'Monday and Thursday',
  voluntary: 'Voluntary',
  other: 'Other',
};

// [month, day, title]
const DAYS: [number, number, string][] = [
  [1, 1, 'Awal Muharam'],
  [1, 9, 'Tasua'],
  [1, 10, 'Asyura'],
  [3, 12, 'Maulidur Rasul'],
  [7, 27, 'Israk dan Mikraj'],
  [8, 15, 'Nisfu Syaaban'],
  [9, 1, 'Awal Ramadan'],
  [9, 17, 'Nuzul Al-Quran'],
  [10, 1, 'Hari Raya Aidilfitri'],
  [12, 9, 'Hari Arafah'],
  [12, 10, 'Hari Raya Aidiladha'],
];

const isTasyrik = (h: HijriDate) => h.month === 12 && h.day >= 11 && h.day <= 13;

/** Fasting is not permitted on the two Eids and the days of Tasyrik. */
export const isFastingForbidden = (h: HijriDate | null) =>
  h !== null && ((h.month === 10 && h.day === 1) || (h.month === 12 && h.day === 10) || isTasyrik(h));

const isAyyamulBidh = (h: HijriDate) =>
  h.day >= 13 && h.day <= 15 && h.month !== 9 && !isFastingForbidden(h);

export function presetEvents(h: HijriDate | null): string[] {
  if (!h) return [];
  const titles = DAYS.filter(([m, d]) => m === h.month && d === h.day).map(([, , title]) => title);
  if (isTasyrik(h)) titles.push('Hari Tasyrik');
  if (isAyyamulBidh(h)) titles.push('Ayyamul Bidh');
  return titles;
}

/** Fasts that suit a date, most significant first. */
export function suggestedFasts(date: DateKey, h: HijriDate | null): FastType[] {
  if (isFastingForbidden(h)) return [];
  const fasts: FastType[] = [];
  if (h) {
    if (h.month === 9) return ['ramadan'];
    if (h.month === 12 && h.day === 9) fasts.push('arafah');
    if (h.month === 1 && h.day === 9) fasts.push('tasua');
    if (h.month === 1 && h.day === 10) fasts.push('asyura');
    if (isAyyamulBidh(h)) fasts.push('ayyamul-bidh');
    if (h.month === 10) fasts.push('syawal');
  }
  if ([1, 4].includes(weekday(date))) fasts.push('monday-thursday');
  return fasts;
}

/** Whether a user's own event falls on a date, following its way of repeating. */
export function eventFallsOn(
  event: Pick<CalendarEvent, 'date' | 'repeats'>,
  date: DateKey,
  hijriOn: (date: DateKey) => HijriDate | null,
): boolean {
  if (date < event.date) return false;
  if (event.repeats === 'none') return date === event.date;
  if (event.repeats === 'yearly') {
    // 29 February falls on the 28th in ordinary years.
    if (event.date.slice(5) === '02-29' && date.slice(5) === '02-28') {
      return new Date(Date.UTC(Number(date.slice(0, 4)), 2, 0)).getUTCDate() === 28;
    }
    return date.slice(5) === event.date.slice(5);
  }
  const origin = hijriOn(event.date);
  const h = hijriOn(date);
  if (!origin || !h || h.month !== origin.month) return false;
  return h.day === Math.min(origin.day, h.length);
}
