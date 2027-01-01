import { describe, expect, it } from 'vitest';
import { addDays, dayNumber, daysInYear, isDateKey, weekDates, weekday } from '../src/lib/dates';
import { newMeasure, parseValues } from '../src/lib/measures';
import { defaultRule, isDueOn, occurrenceStatus, pastDueDates, scheduleOn } from '../src/lib/schedule';
import type { Schedule } from '../src/lib/types';

const schedule = (over: Partial<Schedule>): Schedule => ({
  id: 's', createdAt: '', updatedAt: '', deletedAt: null, activityId: 'a',
  ...defaultRule(), startsOn: '2026-12-01', endsOn: null, ...over,
});

describe('dates', () => {
  it('numbers the days of a year', () => {
    expect(['2026-01-01', '2026-03-01', '2026-12-31'].map(dayNumber)).toEqual([1, 60, 365]);
    expect(['2028-03-01', '2028-12-31'].map(dayNumber)).toEqual([61, 366]);
    expect([daysInYear(2026), daysInYear('2028')]).toEqual([365, 366]);
  });

  it('crosses months, years and leap days', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });
  it('starts weeks on Monday', () => {
    expect(weekday('2026-12-27')).toBe(7);
    expect(weekDates('2026-12-27')[0]).toBe('2026-12-21');
  });
  it('rejects impossible dates', () => {
    expect(isDateKey('2026-02-30')).toBe(false);
    expect(isDateKey('2026-02-28')).toBe(true);
  });
});

describe('schedules', () => {
  it('uses the rule that applied on the day', () => {
    const old = schedule({ id: 'old', endsOn: '2026-12-10' });
    const current = schedule({ id: 'new', kind: 'weekdays', startsOn: '2026-12-11' });
    expect(scheduleOn([current, old], '2026-12-10')?.id).toBe('old');
    expect(scheduleOn([old, current], '2026-12-11')?.id).toBe('new');
    expect(scheduleOn([old, current], '2026-11-30')).toBeUndefined();
  });
  it('only fixed schedules fall due', () => {
    expect(isDueOn({ ...defaultRule(), kind: 'weekdays', days: [1] }, '2026-12-21')).toBe(true);
    expect(isDueOn({ ...defaultRule(), kind: 'weekdays', days: [1] }, '2026-12-22')).toBe(false);
    expect(isDueOn({ ...defaultRule(), kind: 'weekly-target' }, '2026-12-21')).toBe(false);
    expect(isDueOn({ ...defaultRule(), kind: 'none' }, '2026-12-21')).toBe(false);
  });
  it('lists past due dates without today', () => {
    expect(pastDueDates(schedule({ startsOn: '2026-12-20' }), '2026-12-22')).toEqual([
      '2026-12-20', '2026-12-21',
    ]);
  });
});

describe('occurrence status', () => {
  const at = (s: string) => new Date(s);
  const timed = { ...defaultRule(), time: '08:00', windowMinutes: 60 };
  const day = '2026-12-22';
  it('moves from upcoming to pending to overdue', () => {
    expect(occurrenceStatus(timed, day, false, undefined, at('2026-12-22T07:59:00'))).toBe('upcoming');
    expect(occurrenceStatus(timed, day, false, undefined, at('2026-12-22T08:00:00'))).toBe('pending');
    expect(occurrenceStatus(timed, day, false, undefined, at('2026-12-22T09:00:00'))).toBe('overdue');
  });
  it('keeps a late window open past midnight', () => {
    const late = { ...timed, time: '23:30' };
    expect(occurrenceStatus(late, day, false, undefined, at('2026-12-23T00:10:00'))).toBe('pending');
  });
  it('without a time, is pending all day and overdue the next', () => {
    expect(occurrenceStatus(defaultRule(), day, false, undefined, at('2026-12-22T23:59:00'))).toBe('pending');
    expect(occurrenceStatus(defaultRule(), day, false, undefined, at('2026-12-23T00:00:00'))).toBe('overdue');
  });
  it('puts records before decisions', () => {
    expect(occurrenceStatus(timed, day, true, 'missed', at('2026-12-22T12:00:00'))).toBe('completed');
    expect(occurrenceStatus(timed, day, false, 'skipped', at('2026-12-22T12:00:00'))).toBe('skipped');
  });
});

describe('measurements', () => {
  const distance = newMeasure('distance', 'm');
  const duration = newMeasure('duration');
  it('accepts any one of several measurements', () => {
    expect(parseValues([distance, duration], { [distance.id]: 300, [duration.id]: null }, '')).toEqual({
      values: [{ measureId: distance.id, kind: 'distance', unit: 'm', value: 300 }],
    });
  });
  it('rejects empty, zero and negative input', () => {
    expect(parseValues([distance], {}, '')).toHaveProperty('error');
    expect(parseValues([distance], { [distance.id]: 0 }, '')).toHaveProperty('error');
    expect(parseValues([distance], { [distance.id]: -5 }, '')).toHaveProperty('error');
  });
  it('needs text for a journal and nothing for a checkbox', () => {
    expect(parseValues([newMeasure('journal')], {}, ' ')).toHaveProperty('error');
    expect(parseValues([newMeasure('journal')], {}, 'Good day')).toEqual({ values: [] });
    expect(parseValues([], {}, '')).toEqual({ values: [] });
  });
});

it('uses the schedule made last when two start on the same day', () => {
  const at = (id: string, createdAt: string) =>
    ({ ...defaultRule(), id, createdAt, updatedAt: '', deletedAt: null, activityId: 'a', startsOn: '2026-12-21', endsOn: null }) as Schedule;
  const early = at('z', '2026-12-21T01:00:00.000Z');
  const late = at('a', '2026-12-21T02:00:00.000Z');
  expect(scheduleOn([early, late], '2026-12-22')).toBe(late);
  expect(scheduleOn([late, early], '2026-12-22')).toBe(late);
});
