import published from './hijri-months.json';
import type { DateKey } from './types';

export const HIJRI_MONTHS = [
  'Muharam', 'Safar', 'Rabiulawal', 'Rabiulakhir', 'Jamadilawal', 'Jamadilakhir',
  'Rejab', 'Syaaban', 'Ramadan', 'Syawal', 'Zulkaedah', 'Zulhijjah',
];

/** Distinct at a glance, unlike the first three letters of Syaaban and Syawal. */
export const HIJRI_SHORT = [
  'Muh', 'Saf', 'Raw', 'Rak', 'Jaw', 'Jak', 'Rej', 'Syb', 'Ram', 'Syw', 'Zkd', 'Zhj',
];

/**
 * - `published`: from JAKIM's calendar.
 * - `confirmed`: set by the user after an official announcement.
 * - `estimated`: worked out from the average length of a lunar month.
 */
export type HijriSource = 'published' | 'confirmed' | 'estimated';

export interface HijriMonth {
  /** `YYYY-MM`, Hijri. */
  key: string;
  year: number;
  month: number;
  start: DateKey;
  length: number;
  source: HijriSource;
}

export interface HijriDate extends HijriMonth {
  day: number;
}

const LUNATION = 29.530588;
const YEARS_BEFORE = 10;
const YEARS_AFTER = 30;

const toDay = (key: DateKey) => Date.parse(key) / 86_400_000;
const toKey = (day: number): DateKey => new Date(day * 86_400_000).toISOString().slice(0, 10);
const toIndex = (key: string) => Number(key.slice(0, 4)) * 12 + Number(key.slice(5)) - 1;
const toMonthKey = (index: number) =>
  `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;

const known = new Map(Object.entries(published).map(([key, start]) => [toIndex(key), toDay(start)]));
const firstKnown = Math.min(...known.keys());
const lastKnown = Math.max(...known.keys());

function expected(index: number): number {
  const exact = known.get(index);
  if (exact !== undefined) return exact;
  const anchor = index < firstKnown ? firstKnown : lastKnown;
  return known.get(anchor)! + Math.round((index - anchor) * LUNATION);
}

export class HijriCalendar {
  #months: HijriMonth[] = [];
  #starts: number[] = [];
  #first = firstKnown - YEARS_BEFORE * 12;

  /** `confirmed` maps Hijri months (`1448-09`) to the date they were announced to start. */
  constructor(confirmed: ReadonlyMap<string, DateKey> = new Map()) {
    const last = lastKnown + YEARS_AFTER * 12;
    const sources: HijriSource[] = [];
    for (let i = this.#first; i <= last; i++) {
      const announced = confirmed.get(toMonthKey(i));
      let start = announced ? toDay(announced) : expected(i);
      const previous = this.#starts.at(-1);
      // A lunar month has 29 or 30 days, so moving one start can push the next.
      if (previous !== undefined) start = Math.min(previous + 30, Math.max(previous + 29, start));
      sources.push(
        announced && start === toDay(announced)
          ? 'confirmed'
          : known.get(i) === start
            ? 'published'
            : 'estimated',
      );
      this.#starts.push(start);
    }
    for (let n = 0; n < this.#starts.length - 1; n++) {
      const key = toMonthKey(this.#first + n);
      this.#months.push({
        key,
        year: Number(key.slice(0, 4)),
        month: Number(key.slice(5)),
        start: toKey(this.#starts[n]),
        length: this.#starts[n + 1] - this.#starts[n],
        source: sources[n],
      });
    }
  }

  /** Null for dates decades away from the published calendar. */
  on(date: DateKey): HijriDate | null {
    const day = toDay(date);
    let low = 0;
    let high = this.#months.length - 1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      const offset = day - this.#starts[mid];
      if (offset < 0) high = mid - 1;
      else if (offset >= this.#months[mid].length) low = mid + 1;
      else return { ...this.#months[mid], day: offset + 1 };
    }
    return null;
  }

  month(key: string): HijriMonth | undefined {
    return this.#months[toIndex(key) - this.#first];
  }

  /** The two dates a month can begin on, depending on whether the moon is seen. */
  possibleStarts(key: string): [DateKey, DateKey] | null {
    const previous = this.#starts[toIndex(key) - this.#first - 1];
    return previous === undefined ? null : [toKey(previous + 29), toKey(previous + 30)];
  }

  previousName = (key: string) => HIJRI_MONTHS[(toIndex(key) + 11) % 12];
}

export const formatHijri = (h: Pick<HijriDate, 'day' | 'month' | 'year'>) =>
  `${h.day} ${HIJRI_MONTHS[h.month - 1]} ${h.year}`;

export const SOURCE_LABELS: Record<HijriSource, string> = {
  published: 'JAKIM calendar',
  confirmed: 'Confirmed by you',
  estimated: 'Estimated',
};
