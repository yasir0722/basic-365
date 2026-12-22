import { describe, expect, it } from 'vitest';
import { goalError, goalProgress, goalYears, weeksMet, yearSummary } from '../src/lib/goals';
import type { ActivityRecord, Goal, GoalStep, MeasureKind } from '../src/lib/types';

const TODAY = '2026-12-22'; // a Tuesday
const base = { id: 'x', createdAt: '', updatedAt: '', deletedAt: null };
const goal = (over: Partial<Goal>): Goal => ({
  ...base, title: 'Goal', kind: 'total', measure: 'distance', unit: 'km', target: 20,
  baseline: null, startsOn: '2026-01-01', endsOn: null, ...over,
});
const rec = (date: string, value?: number, unit = 'm', kind: MeasureKind = 'distance'): ActivityRecord => ({
  ...base, activityId: 'a', date, at: `${date}T01:00:00.000Z`, timezone: 'UTC', tagIds: [], note: '',
  values: value === undefined ? [] : [{ measureId: 'm', kind, unit, value }],
});
const step = (date: string): GoalStep => ({ ...base, goalId: 'x', title: 'Book', date });

describe('the swimming example from the spec', () => {
  const swims = [rec('2026-12-21', 300), rec('2026-12-21', 400), rec('2026-12-23', 700)];
  it('judges a session goal by the best single record, not the sum', () => {
    const g = goal({ kind: 'best', target: 1 });
    expect(goalProgress(g, swims, [], '2026-12-23')).toMatchObject({ current: 0.7, percent: 70, achievedOn: null });
    const later = goalProgress(g, [...swims, rec('2026-12-28', 1000), rec('2026-12-29', 500)], [], '2026-12-29');
    expect(later).toMatchObject({ current: 1, state: 'achieved', achievedOn: '2026-12-28' });
  });
  it('adds the same records up for a total', () => {
    expect(goalProgress(goal({}), swims, [], '2026-12-23')).toMatchObject({ current: 1.4, percent: 7 });
  });
});

describe('totals', () => {
  it('converts units and ignores other measurements', () => {
    const records = [rec('2026-02-01', 1.5, 'km'), rec('2026-02-02', 500), rec('2026-02-03', 30, 'min', 'duration'), rec('2026-02-04')];
    expect(goalProgress(goal({}), records, [], TODAY).current).toBe(2);
  });
  it('reaches a target through decimal sums', () => {
    const g = goal({ target: 0.3 });
    expect(goalProgress(g, [rec('2026-02-01', 0.1, 'km'), rec('2026-02-02', 0.2, 'km')], [], TODAY).state).toBe('achieved');
  });
  it('only counts records between the dates', () => {
    const g = goal({ startsOn: '2026-02-01', endsOn: '2026-02-28' });
    const p = goalProgress(g, [rec('2026-01-31', 1, 'km'), rec('2026-02-28', 2, 'km'), rec('2026-03-01', 4, 'km')], [], TODAY);
    expect(p).toMatchObject({ current: 2, state: 'ended' });
  });
  it('counts sessions when nothing is measured', () => {
    expect(goalProgress(goal({ measure: null, unit: '', target: 4 }), [rec('2026-02-01'), rec('2026-02-01')], [], TODAY).percent).toBe(50);
  });
  it('keeps running across years and still reports each one', () => {
    const g = goal({ startsOn: '2025-06-01' });
    const p = goalProgress(g, [rec('2025-07-01', 5, 'km'), rec('2026-03-01', 3, 'km')], [], TODAY);
    expect(p.current).toBe(8);
    expect(goalYears(g, TODAY)).toEqual(['2026', '2025']);
    expect(yearSummary(g, p, '2026')).toBe('3 km');
    expect(yearSummary(g, p, '2025')).toBe('5 km');
  });
});

describe('reaching a number', () => {
  const g = goal({ kind: 'latest', measure: 'weight', unit: 'kg', baseline: 80, target: 75 });
  const kg = (date: string, v: number) => rec(date, v, 'kg', 'weight');
  it('measures progress downwards from the start', () => {
    expect(goalProgress(g, [kg('2026-02-01', 78)], [], TODAY)).toMatchObject({ current: 78, percent: 40 });
    expect(goalProgress(g, [], [], TODAY)).toMatchObject({ current: null, percent: 0 });
  });
  it('never goes below zero and stays achieved after drifting', () => {
    expect(goalProgress(g, [kg('2026-02-01', 82)], [], TODAY).percent).toBe(0);
    expect(goalProgress(g, [kg('2026-02-01', 75), kg('2026-03-01', 76)], [], TODAY)).toMatchObject({
      state: 'achieved', current: 76, achievedOn: '2026-02-01',
    });
  });
});

describe('weekly habits', () => {
  const g = goal({ kind: 'habit', measure: null, unit: '', target: 2, startsOn: '2026-12-02' }); // Wednesday
  it('does not hold partial weeks against you', () => {
    const p = goalProgress(g, [rec('2026-12-08'), rec('2026-12-09'), rec('2026-12-15'), rec('2026-12-21')], [], TODAY);
    expect(p.weeks.map((w) => [w.start, w.done, w.counted])).toEqual([
      ['2026-11-30', 0, false], ['2026-12-07', 2, true], ['2026-12-14', 1, true], ['2026-12-21', 1, false],
    ]);
    expect(p).toMatchObject({ current: 1, percent: 50, achievedOn: null });
    expect(weeksMet(p.weeks)).toBe('1 of 2 weeks met');
  });
  it('counts this week as soon as it is met', () => {
    const p = goalProgress(g, [rec('2026-12-21'), rec('2026-12-22')], [], TODAY);
    expect(p.weeks.at(-1)).toMatchObject({ met: true, counted: true });
  });
  it('puts a new-year week in the year the goal began', () => {
    const jan = { ...g, startsOn: '2027-01-01' };
    const p = goalProgress(jan, [rec('2027-01-01'), rec('2027-01-02')], [], '2027-01-05');
    expect(yearSummary(jan, p, '2027')).toBe('1 of 1 week met');
  });
});

it('counts milestone steps', () => {
  const g = goal({ kind: 'milestone', measure: null, unit: '', target: 2 });
  expect(goalProgress(g, [], [step('2026-02-01')], TODAY)).toMatchObject({ current: 1, percent: 50 });
  expect(goalProgress(g, [], [step('2026-02-01'), step('2026-03-01')], TODAY).achievedOn).toBe('2026-03-01');
});

it('waits for a goal that has not started', () => {
  expect(goalProgress(goal({ startsOn: '2027-01-01' }), [rec('2026-02-01', 5)], [], TODAY)).toMatchObject({ state: 'upcoming', current: null, percent: 0 });
});

it('explains what is missing', () => {
  expect(goalError(goal({ title: ' ' }), 1)).toContain('name');
  expect(goalError(goal({}), 0)).toContain('activity');
  expect(goalError(goal({ target: 0 }), 1)).toContain('target');
  expect(goalError(goal({ kind: 'habit', target: 2.5 }), 1)).toContain('whole');
  expect(goalError(goal({ kind: 'latest', baseline: null }), 1)).toContain('starting');
  expect(goalError(goal({ endsOn: '2025-01-01' }), 1)).toContain('before');
  expect(goalError(goal({ kind: 'milestone', measure: null }), 0)).toBeNull();
});
