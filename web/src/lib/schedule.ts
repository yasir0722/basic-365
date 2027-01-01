import { addDays, dateKey, toMoment, weekday, WEEKDAYS } from './dates';
import type { ActivityStatus, DateKey, OccurrenceStatus, Schedule, ScheduleRule } from './types';

export const defaultRule = (): ScheduleRule => ({
  kind: 'daily',
  days: [1, 3, 5],
  target: 3,
  time: null,
  windowMinutes: 60,
});

/** Two devices can start a schedule on the same day; the one made last wins. The server's reminders agree. */
const isNewer = (a: Schedule, b: Schedule) =>
  (a.startsOn.localeCompare(b.startsOn) || a.createdAt.localeCompare(b.createdAt) || (a.id > b.id ? 1 : -1)) > 0;

/** The schedule covering a date; the most recent one wins. */
export function scheduleOn(schedules: Schedule[], date: DateKey): Schedule | undefined {
  let found: Schedule | undefined;
  for (const s of schedules) {
    if (s.startsOn > date || (s.endsOn && s.endsOn < date)) continue;
    if (!found || isNewer(s, found)) found = s;
  }
  return found;
}

/** Weekly targets have no fixed day, so they never fall due on a date. */
export const isDueOn = (rule: ScheduleRule, date: DateKey) =>
  rule.kind === 'daily' || (rule.kind === 'weekdays' && rule.days.includes(weekday(date)));

export function occurrenceStatus(
  schedule: ScheduleRule,
  date: DateKey,
  hasRecord: boolean,
  decision: ActivityStatus['status'] | undefined,
  now: Date,
): OccurrenceStatus {
  if (hasRecord) return 'completed';
  if (decision) return decision;
  const today = dateKey(now);
  if (date > today) return 'upcoming';
  if (!schedule.time) return date < today ? 'overdue' : 'pending';
  const due = toMoment(date, schedule.time).getTime();
  if (now.getTime() < due) return 'upcoming';
  // A late-evening window may run past midnight.
  return now.getTime() < due + schedule.windowMinutes * 60_000 ? 'pending' : 'overdue';
}

/** Dates a schedule was due before `today`. */
export function pastDueDates(schedule: Schedule, today: DateKey): DateKey[] {
  const dates: DateKey[] = [];
  const last =
    schedule.endsOn && schedule.endsOn < today ? schedule.endsOn : addDays(today, -1);
  for (let d = schedule.startsOn; d <= last; d = addDays(d, 1)) {
    if (isDueOn(schedule, d)) dates.push(d);
  }
  return dates;
}

export function describeRule(rule: ScheduleRule): string {
  const at = rule.time ? ` at ${rule.time}` : '';
  switch (rule.kind) {
    case 'none':
      return 'Whenever you like';
    case 'daily':
      return `Every day${at}`;
    case 'weekdays':
      return `${[...rule.days]
        .sort()
        .map((d) => WEEKDAYS[d - 1])
        .join(', ')}${at}`;
    case 'weekly-target':
      return rule.target === 1 ? 'Once a week' : `${rule.target} times a week`;
  }
}

export function ruleError(rule: ScheduleRule): string | null {
  if (rule.kind === 'weekdays' && rule.days.length === 0) return 'Choose at least one day.';
  if (
    rule.kind === 'weekly-target' &&
    !(Number.isInteger(rule.target) && rule.target >= 1 && rule.target <= 50)
  )
    return 'Set a weekly target between 1 and 50.';
  return null;
}

export const sameRule = (a: ScheduleRule, b: ScheduleRule) =>
  a.kind === b.kind &&
  a.time === b.time &&
  a.windowMinutes === b.windowMinutes &&
  a.target === b.target &&
  [...a.days].sort().join() === [...b.days].sort().join();
