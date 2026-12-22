import { addDays, formatDate, weekStart } from './dates';
import { convert, formatNumber } from './measures';
import type { ActivityRecord, DateKey, Goal, GoalKind, GoalStep } from './types';

export interface Point {
  date: DateKey;
  value: number;
}

export interface GoalWeek {
  start: DateKey;
  done: number;
  met: boolean;
  /** Partial and unfinished weeks only count once the target is met. */
  counted: boolean;
}

export type GoalState = 'upcoming' | 'active' | 'achieved' | 'ended';

export interface GoalProgress {
  state: GoalState;
  /** Null until something has been recorded. For habits, this week's sessions. */
  current: number | null;
  /** 0 to 100, or null where a percentage would mean nothing. */
  percent: number | null;
  achievedOn: DateKey | null;
  /** How the goal's number moved over time. Empty for habits. */
  series: Point[];
  /** Habits only. */
  weeks: GoalWeek[];
}

type GoalRule = Pick<
  Goal,
  'kind' | 'measure' | 'unit' | 'target' | 'baseline' | 'startsOn' | 'endsOn'
>;

export const GOAL_KINDS: Record<GoalKind, { label: string; hint: string }> = {
  total: { label: 'Add up a total', hint: 'Swim 20 km this year' },
  best: { label: 'Reach it in one session', hint: 'Swim 1 km without stopping' },
  latest: { label: 'Reach a number', hint: 'Get to 75 kg' },
  habit: { label: 'Keep a weekly habit', hint: 'Exercise 3 times a week' },
  milestone: { label: 'Complete a list', hint: 'Read 12 books' },
};

// Keeps sums like 0.1 + 0.2 from falling just short of a target.
const tidy = (n: number) => Math.round(n * 1e6) / 1e6;
const clamp = (n: number) => tidy(Math.min(100, Math.max(0, n)));

/** A record's contribution in the goal's unit, or null if it has none. */
export function valueFor(goal: GoalRule, record: ActivityRecord): number | null {
  if (goal.measure === null) return 1;
  let sum: number | null = null;
  for (const v of record.values) {
    if (v.kind !== goal.measure) continue;
    const value = convert(v.value, v.unit, goal.unit);
    if (value !== null) sum = (sum ?? 0) + value;
  }
  return sum;
}

function buildSeries(goal: GoalRule, records: ActivityRecord[], steps: GoalStep[]): Point[] {
  if (goal.kind === 'milestone') return steps.map((s, i) => ({ date: s.date, value: i + 1 }));
  const series: Point[] = [];
  let running: number | null = null;
  for (const record of records) {
    const value = valueFor(goal, record);
    if (value === null) continue;
    if (goal.kind === 'total') running = (running ?? 0) + value;
    else if (goal.kind === 'best') running = Math.max(running ?? value, value);
    else running = value;
    series.push({ date: record.date, value: tidy(running) });
  }
  return series;
}

function buildWeeks(goal: GoalRule, records: ActivityRecord[], today: DateKey): GoalWeek[] {
  const last = goal.endsOn && goal.endsOn < today ? goal.endsOn : today;
  const counts = new Map<DateKey, number>();
  for (const r of records) {
    const start = weekStart(r.date);
    counts.set(start, (counts.get(start) ?? 0) + 1);
  }
  const weeks: GoalWeek[] = [];
  for (let start = weekStart(goal.startsOn); start <= last; start = addDays(start, 7)) {
    const end = addDays(start, 6);
    const done = counts.get(start) ?? 0;
    const met = done >= goal.target;
    const whole =
      start >= goal.startsOn && end < today && (!goal.endsOn || end <= goal.endsOn);
    weeks.push({ start, done, met, counted: met || whole });
  }
  return weeks;
}

/** `records` must be in time order and belong to the goal's activities. */
export function goalProgress(
  goal: GoalRule,
  records: ActivityRecord[],
  steps: GoalStep[],
  today: DateKey,
): GoalProgress {
  const inRange = (date: DateKey) =>
    date >= goal.startsOn && (!goal.endsOn || date <= goal.endsOn);
  const counted = records.filter((r) => inRange(r.date));
  const over = goal.endsOn !== null && goal.endsOn < today;
  const waiting = goal.startsOn > today;
  const state: GoalState = waiting ? 'upcoming' : over ? 'ended' : 'active';

  if (goal.kind === 'habit') {
    const weeks = waiting ? [] : buildWeeks(goal, counted, today);
    const full = weeks.filter((w) => w.counted);
    const current = weeks.at(-1)?.done ?? 0;
    return {
      state,
      current,
      percent: over
        ? full.length
          ? clamp((full.filter((w) => w.met).length / full.length) * 100)
          : null
        : clamp((current / goal.target) * 100),
      achievedOn: null,
      series: [],
      weeks,
    };
  }

  // Steps are entered by hand for this goal, so they count whatever their date.
  const series = buildSeries(goal, counted, steps);
  const down = goal.kind === 'latest' && goal.baseline !== null && goal.target < goal.baseline;
  const reached = (v: number) => (down ? v <= goal.target : v >= goal.target);
  // Reaching a weight once counts, even if later measurements drift.
  const achievedOn = series.find((p) => reached(p.value))?.date ?? null;
  const current = series.at(-1)?.value ?? null;

  let percent: number | null;
  if (goal.kind === 'latest') {
    percent =
      goal.baseline === null || goal.baseline === goal.target
        ? null
        : current === null
          ? 0
          : clamp(((current - goal.baseline) / (goal.target - goal.baseline)) * 100);
  } else {
    percent = clamp(((current ?? 0) / goal.target) * 100);
  }
  return { state: achievedOn ? 'achieved' : state, current, percent, achievedOn, series, weeks: [] };
}

// A week belongs to the year holding most of it, but never one before the goal.
const weekYear = (goal: GoalRule, week: GoalWeek) => {
  const middle = addDays(week.start, 3);
  return (middle < goal.startsOn ? goal.startsOn : middle).slice(0, 4);
};

const plural = (n: number, word: string) => `${formatNumber(n)} ${word}${n === 1 ? '' : 's'}`;

export const weeksMet = (weeks: GoalWeek[]) => {
  const counted = weeks.filter((w) => w.counted);
  return counted.length
    ? `${counted.filter((w) => w.met).length} of ${plural(counted.length, 'week')} met`
    : 'No full weeks yet';
};

export const goalAmount = (goal: GoalRule, value: number) =>
  goal.kind === 'milestone'
    ? `${formatNumber(value)} done`
    : goal.measure === null
      ? plural(value, 'session')
      : formatNumber(value, goal.unit);

/** Years a goal has been running, newest first. */
export function goalYears(goal: GoalRule, today: DateKey): string[] {
  const last = Number((goal.endsOn && goal.endsOn < today ? goal.endsOn : today).slice(0, 4));
  const years: string[] = [];
  for (let y = last; y >= Number(goal.startsOn.slice(0, 4)); y--) years.push(String(y));
  return years;
}

/** What happened within one year. The goal itself keeps running across years. */
export function yearSummary(goal: GoalRule, progress: GoalProgress, year: string): string {
  if (goal.kind === 'habit') {
    return weeksMet(progress.weeks.filter((w) => weekYear(goal, w) === year));
  }
  const points = progress.series.filter((p) => p.date.slice(0, 4) === year);
  const end = points.at(-1);
  if (!end) return 'Nothing recorded';
  if (goal.kind === 'total' || goal.kind === 'milestone') {
    const before = progress.series.filter((p) => p.date.slice(0, 4) < year).at(-1)?.value ?? 0;
    return goalAmount(goal, tidy(end.value - before));
  }
  return `${goal.kind === 'best' ? 'Best' : 'Last'} ${goalAmount(goal, end.value)}`;
}

/** The two halves of a goal's headline: where it is, and where it's going. */
export function goalHeadline(goal: GoalRule, progress: GoalProgress): [string, string] {
  const { current } = progress;
  if (goal.kind === 'habit') {
    return progress.state === 'ended'
      ? [weeksMet(progress.weeks), `${goal.target} a week`]
      : [formatNumber(current ?? 0), `of ${goal.target} this week`];
  }
  if (goal.kind === 'milestone' || goal.kind === 'total') {
    const unit = goal.measure === null ? (goal.kind === 'total' ? 'sessions' : '') : goal.unit;
    return [formatNumber(current ?? 0), `of ${formatNumber(goal.target, unit)}`];
  }
  const target = formatNumber(goal.target, goal.unit);
  if (current === null) return ['No records yet', `target ${target}`];
  return [formatNumber(current, goal.unit), `${goal.kind === 'best' ? 'best' : 'now'}, target ${target}`];
}

export function goalTiming(goal: GoalRule, progress: GoalProgress, today: DateKey): string {
  const date = (key: DateKey) =>
    formatDate(key, {
      day: 'numeric',
      month: 'short',
      ...(key.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }),
    });
  if (progress.achievedOn) return `Reached ${date(progress.achievedOn)}`;
  if (progress.state === 'upcoming') return `Starts ${date(goal.startsOn)}`;
  if (progress.state === 'ended') return `Ended ${date(goal.endsOn!)}`;
  if (goal.endsOn) return `Until ${date(goal.endsOn)}`;
  return goal.kind === 'habit' ? weeksMet(progress.weeks) : `Since ${date(goal.startsOn)}`;
}

export function goalError(goal: GoalRule & { title: string }, activityCount: number): string | null {
  if (!goal.title.trim()) return 'Give the goal a name.';
  if (goal.kind !== 'milestone' && activityCount === 0) return 'Choose at least one activity.';
  if (!Number.isFinite(goal.target) || goal.target <= 0) return 'Set a target above 0.';
  if (
    (goal.kind === 'habit' || goal.kind === 'milestone' || goal.measure === null) &&
    !Number.isInteger(goal.target)
  )
    return 'The target needs to be a whole number.';
  if (goal.kind === 'latest') {
    if (goal.baseline === null || !Number.isFinite(goal.baseline))
      return 'Enter where you are starting from.';
    if (goal.baseline === goal.target) return 'The target needs to differ from the starting value.';
  }
  if (!goal.startsOn) return 'Choose a start date.';
  if (goal.endsOn && goal.endsOn < goal.startsOn) return 'The target date is before the start date.';
  return null;
}
