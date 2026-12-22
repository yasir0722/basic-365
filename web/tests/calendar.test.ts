import { describe, expect, it } from 'vitest';
import { addDays } from '../src/lib/dates';
import { level, yearGrid } from '../src/lib/heatmap';
import { formatHijri, HijriCalendar } from '../src/lib/hijri';
import published from '../src/lib/hijri-months.json';
import { eventFallsOn, isFastingForbidden, presetEvents, suggestedFasts } from '../src/lib/observances';

const calendar = new HijriCalendar();
const hijri = (d: string) => formatHijri(calendar.on(d)!);
const events = (d: string) => presetEvents(calendar.on(d));
const fasts = (d: string) => suggestedFasts(d, calendar.on(d));

describe('Hijri calendar', () => {
  it('follows every month JAKIM published', () => {
    for (const [key, start] of Object.entries(published)) {
      expect(calendar.on(start)).toMatchObject({ key, day: 1, source: 'published' });
    }
  });
  it('matches known Malaysian dates', () => {
    expect(hijri('2026-06-17')).toBe('1 Muharam 1448');
    expect(hijri('2026-12-22')).toBe('12 Rejab 1448');
    expect(hijri('2027-03-10')).toBe('1 Syawal 1448');
  });
  it('estimates outside the published years without gaps', () => {
    let previous = calendar.on('2020-01-01')!;
    for (let d = '2020-01-02'; d < '2040-01-01'; d = addDays(d, 1)) {
      const now = calendar.on(d)!;
      expect(now.day === previous.day + 1 || (now.day === 1 && previous.day >= 29 && previous.day <= 30)).toBe(true);
      previous = now;
    }
    expect(calendar.on('2030-01-01')?.source).toBe('estimated');
    expect(calendar.on('2100-01-01')).toBeNull();
  });
  it('offers the two possible starts and accepts either', () => {
    expect(calendar.possibleStarts('1448-09')).toEqual(['2027-02-08', '2027-02-09']);
    const moved = new HijriCalendar(new Map([['1448-09', '2027-02-09']]));
    expect(moved.on('2027-02-08')).toMatchObject({ month: 8, day: 30 });
    expect(moved.on('2027-02-09')).toMatchObject({ month: 9, day: 1, source: 'confirmed' });
    expect(moved.on('2027-03-10')).toMatchObject({ month: 10, day: 1, source: 'published' });
  });
  it('keeps neighbouring months at 29 or 30 days after a correction', () => {
    // Zulkaedah would last 31 days if only Syawal's start moved.
    const moved = new HijriCalendar(new Map([['1448-10', '2027-03-09']]));
    expect(moved.month('1448-10')?.length).toBe(30);
    expect(moved.month('1448-11')).toMatchObject({ start: '2027-04-08', source: 'estimated' });
  });
  it('ignores an impossible correction', () => {
    const moved = new HijriCalendar(new Map([['1448-09', '2027-05-01']]));
    expect(moved.month('1448-09')).toMatchObject({ start: '2027-02-09', source: 'estimated' });
  });
});

describe('observances', () => {
  it('places the special days', () => {
    expect(events('2026-06-25')).toEqual(['Tasua']);
    expect(events('2026-06-26')).toEqual(['Asyura']);
    expect(events('2026-05-26')).toEqual(['Hari Arafah']);
    expect(events('2026-05-27')).toEqual(['Hari Raya Aidiladha']);
    expect(events('2026-12-23')).toEqual(['Ayyamul Bidh']);
  });
  it('suggests fasts for the day', () => {
    expect(fasts('2026-12-24')).toEqual(['ayyamul-bidh', 'monday-thursday']);
    expect(fasts('2026-12-22')).toEqual([]);
    expect(fasts('2027-02-11')).toEqual(['ramadan']);
    expect(fasts('2026-05-26')).toEqual(['arafah']);
    expect(fasts('2027-03-11')).toEqual(['syawal', 'monday-thursday']);
  });
  it('never suggests fasting on Eid or Tasyrik', () => {
    for (const d of ['2027-03-10', '2026-05-27', '2026-05-28', '2026-05-29', '2026-05-30']) {
      expect(isFastingForbidden(calendar.on(d))).toBe(true);
      expect(fasts(d)).toEqual([]);
    }
    expect(events('2026-05-30')).toEqual(['Hari Tasyrik']);
    expect(fasts('2026-05-31')).toEqual(['ayyamul-bidh']);
  });
  it('repeats own events by either calendar', () => {
    const on = (d: string) => calendar.on(d);
    expect(eventFallsOn({ date: '2026-03-01', repeats: 'none' }, '2027-03-01', on)).toBe(false);
    expect(eventFallsOn({ date: '2026-03-01', repeats: 'yearly' }, '2027-03-01', on)).toBe(true);
    expect(eventFallsOn({ date: '2026-03-01', repeats: 'yearly' }, '2025-03-01', on)).toBe(false);
    expect(eventFallsOn({ date: '2028-02-29', repeats: 'yearly' }, '2029-02-28', on)).toBe(true);
    expect(eventFallsOn({ date: '2028-02-29', repeats: 'yearly' }, '2032-02-28', on)).toBe(false);
    expect(eventFallsOn({ date: '2026-06-17', repeats: 'hijri-yearly' }, '2027-06-06', on)).toBe(true);
    expect(eventFallsOn({ date: '2026-06-17', repeats: 'hijri-yearly' }, '2027-06-17', on)).toBe(false);
  });
});

describe('heatmap', () => {
  it('covers each day of the year once, Monday first', () => {
    for (const [year, days] of [[2026, 365], [2028, 366]] as const) {
      const grid = yearGrid(year);
      const flat = grid.flat().filter(Boolean);
      expect(flat).toHaveLength(days);
      expect(new Set(flat).size).toBe(days);
    }
    expect(yearGrid(2026)[0]).toEqual([null, null, null, '2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04']);
  });
  it('keeps full colour for complete days', () => {
    expect([[0, 5], [1, 5], [2, 5], [4, 5], [5, 5], [1, 1]].map(([done, total]) => level({ done, total }))).toEqual([0, 1, 2, 3, 4, 4]);
  });
});
