import { toMoment } from './dates';
import { nameOn } from './names';
import type { Activity, DateKey, OccurrenceStatus, ScheduleRule } from './types';

export interface Reminder {
  /** Changes with the time, so rescheduling an activity arms it again. */
  key: string;
  at: number;
  title: string;
  body: string;
  date: DateKey;
  /** Absent for the daily check-in. */
  activityId?: string;
  /** Snoozed yesterday, past midnight. */
  late?: boolean;
}

export interface ReminderState {
  /** Reminder key to when it was shown. */
  shown: Record<string, number>;
  /** Reminder key to when it should come back. */
  snoozed: Record<string, number>;
}

interface Due {
  activity: Pick<Activity, 'id' | 'name' | 'remindBefore' | 'jumaat'>;
  schedule: Pick<ScheduleRule, 'time'>;
  date: DateKey;
  status: OccurrenceStatus;
}

const MINUTE = 60_000;
/** Past this, a reminder is old news and the Today screen says it better. */
const GRACE = 30 * MINUTE;
export const SNOOZE = 10 * MINUTE;

export const REMINDER_OPTIONS: [minutes: number, label: string][] = [
  [0, 'At the time'],
  [5, '5 minutes before'],
  [10, '10 minutes before'],
  [15, '15 minutes before'],
  [30, '30 minutes before'],
  [60, '1 hour before'],
];

export const isUnsettled = (status: OccurrenceStatus) =>
  status === 'upcoming' || status === 'pending' || status === 'overdue';

export function activityReminders(occurrences: Due[]): Reminder[] {
  return occurrences.flatMap(({ activity, schedule, date, status }) => {
    const before = activity.remindBefore ?? null;
    if (before === null || !schedule.time || !isUnsettled(status)) return [];
    return {
      key: `${activity.id}:${date}:${schedule.time}:${before}`,
      at: toMoment(date, schedule.time).getTime() - before * MINUTE,
      title: nameOn(activity, date),
      body: `Scheduled for ${schedule.time}`,
      date,
      activityId: activity.id,
    };
  });
}

export function checkIn(time: string | null, date: DateKey, occurrences: Due[]): Reminder[] {
  const open = occurrences.filter((o) => isUnsettled(o.status)).length;
  if (!time || open === 0) return [];
  return [
    {
      key: `check-in:${date}:${time}`,
      at: toMoment(date, time).getTime(),
      title: 'How did today go?',
      body: `${open} ${open === 1 ? 'activity is' : 'activities are'} still open`,
      date,
    },
  ];
}

/** The reminders to show now, each once, plus any whose snooze has run out. */
export function dueNow(reminders: Reminder[], state: ReminderState, now: number): Reminder[] {
  const recent = (at: number) => at <= now && now - at < GRACE;
  return reminders.filter(({ key, at }) =>
    key in state.snoozed ? recent(state.snoozed[key]) : recent(at) && !(key in state.shown),
  );
}

/** Forgets entries old enough that they can't matter any more. */
export function prune(state: ReminderState, now: number): ReminderState {
  const keep = (map: Record<string, number>) =>
    Object.fromEntries(Object.entries(map).filter(([, at]) => now - at < 2 * 24 * 60 * MINUTE));
  return { shown: keep(state.shown), snoozed: keep(state.snoozed) };
}
