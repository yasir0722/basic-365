import { nameOn } from '../src/lib/names';
import { expect, it } from 'vitest';
import { activityReminders, checkIn, dueNow, prune } from '../src/lib/reminders';
import type { OccurrenceStatus } from '../src/lib/types';

const at = (time: string) => new Date(`2026-12-22T${time}:00`).getTime();
const due = (status: OccurrenceStatus, remindBefore: number | null | undefined = 10, time: string | null = '08:00') => ({
  activity: { id: 'a', name: 'Jog', remindBefore }, schedule: { time }, date: '2026-12-22', status,
});
const none = { shown: {}, snoozed: {} };

it('fires before the scheduled time, once', () => {
  const list = activityReminders([due('upcoming')]);
  expect(dueNow(list, none, at('07:49'))).toEqual([]);
  expect(dueNow(list, none, at('07:50'))).toHaveLength(1);
  expect(dueNow(list, { ...none, shown: { [list[0].key]: 1 } }, at('07:51'))).toEqual([]);
});

it('says nothing about old, settled or silent activities', () => {
  expect(dueNow(activityReminders([due('overdue')]), none, at('09:00'))).toEqual([]);
  for (const o of [due('completed'), due('missed'), due('skipped'), due('pending', null), due('pending', 10, null)]) {
    expect(activityReminders([o])).toEqual([]);
  }
  expect(activityReminders([{ ...due('pending'), activity: { id: 'a', name: 'Before reminders existed' } }])).toEqual([]);
});

it('comes back after a snooze', () => {
  const list = activityReminders([due('pending')]);
  const state = { shown: { [list[0].key]: 1 }, snoozed: { [list[0].key]: at('08:20') } };
  expect(dueNow(list, state, at('08:19'))).toEqual([]);
  expect(dueNow(list, state, at('08:20'))).toHaveLength(1);
});

it('arms again when the time changes', () => {
  const [before] = activityReminders([due('pending')]);
  const [after] = activityReminders([due('pending', 10, '20:00')]);
  expect(after.key).not.toBe(before.key);
});

it('reminds the evening before when the lead time crosses midnight', () => {
  const [r] = activityReminders([{ ...due('upcoming', 30, '00:10'), date: '2026-12-23' }]);
  expect(r.at).toBe(at('23:40'));
});

it('checks in only when something is open', () => {
  expect(checkIn('21:00', '2026-12-22', [due('completed')])).toEqual([]);
  expect(checkIn(null, '2026-12-22', [due('pending')])).toEqual([]);
  expect(checkIn('21:00', '2026-12-22', [due('pending', null, null), due('completed')])[0].body).toBe('1 activity is still open');
});

it('forgets old entries', () => {
  const now = at('12:00');
  expect(prune({ shown: { a: now - 3 * 864e5, b: now }, snoozed: {} }, now).shown).toEqual({ b: now });
});

it('calls Zohor Jumaat on Fridays only', () => {
  const on = (date: string) =>
    activityReminders([{ ...due('pending', 10, '13:15'), activity: { id: 'z', name: 'Zohor', remindBefore: 10 }, date }])[0].title;
  expect([on('2026-12-31'), on('2027-01-01'), on('2027-01-02')]).toEqual(['Zohor', 'Jumaat', 'Zohor']);
  expect(nameOn({ name: 'Asar' }, '2027-01-01')).toBe('Asar');
});
