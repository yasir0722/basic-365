/** Local calendar date, `YYYY-MM-DD`. */
export type DateKey = string;

/** Fields shared by everything stored, so records can be synchronised later. */
export interface Entity {
  id: string;
  createdAt: string;
  updatedAt: string;
  /** Set instead of removing the row, so a deletion can reach other devices. */
  deletedAt: string | null;
}

export interface Category extends Entity {
  name: string;
}

export type MeasureKind =
  | 'duration'
  | 'distance'
  | 'reps'
  | 'weight'
  | 'quantity'
  | 'number'
  | 'journal';

export interface Measure {
  id: string;
  kind: MeasureKind;
  unit: string;
}

export interface Activity extends Entity {
  name: string;
  categoryId: string;
  /** Empty means a simple checkbox. */
  measures: Measure[];
  archived: boolean;
  /** Minutes before the scheduled time. Missing or null means no reminder. */
  remindBefore?: number | null;
  /** For Zohor: false when it stays Zohor on Fridays too. */
  jumaat?: boolean | null;
}

export type ScheduleKind = 'none' | 'daily' | 'weekdays' | 'weekly-target';

export interface ScheduleRule {
  kind: ScheduleKind;
  /** ISO weekdays (1 = Monday) for `weekdays`. */
  days: number[];
  /** Sessions per week for `weekly-target`. */
  target: number;
  /** `HH:MM` local time, or null for any time of day. */
  time: string | null;
  /** How long after `time` before the activity counts as overdue. */
  windowMinutes: number;
}

/**
 * A rule and the dates it covers. Changing a schedule closes the old row and
 * opens a new one, so past days keep the schedule they actually had.
 */
export interface Schedule extends Entity, ScheduleRule {
  activityId: string;
  startsOn: DateKey;
  endsOn: DateKey | null;
}

export interface RecordValue {
  measureId: string;
  kind: MeasureKind;
  /** Copied from the measure, so later unit changes don't rewrite history. */
  unit: string;
  value: number;
}

export interface ActivityRecord extends Entity {
  activityId: string;
  /** Local date the activity happened on. */
  date: DateKey;
  /** Exact moment in UTC. */
  at: string;
  timezone: string;
  values: RecordValue[];
  tagIds: string[];
  note: string;
}

/** Only explicit decisions are stored. "Completed" always comes from records. */
export interface ActivityStatus extends Entity {
  activityId: string;
  date: DateKey;
  status: 'missed' | 'skipped';
}

export interface ReflectionTag extends Entity {
  label: string;
  kind: 'well' | 'improve';
  /** Limits the tag to one category; null shows it everywhere. */
  categoryId: string | null;
}

export interface DailyReflection extends Entity {
  date: DateKey;
  text: string;
}

/**
 * - `latest`: reach a number, judged by the newest measurement (body weight).
 * - `best`: reach a number in a single record (swim 1 km in one session).
 * - `total`: add everything up (swim 20 km this year).
 * - `milestone`: tick off named steps (read 12 books).
 * - `habit`: a number of sessions every week.
 */
export type GoalKind = 'latest' | 'best' | 'total' | 'milestone' | 'habit';

/** Progress is never stored: it always comes from records and steps. */
export interface Goal extends Entity {
  title: string;
  kind: GoalKind;
  /** What is measured. Null counts sessions (`total`, `habit`) or steps. */
  measure: MeasureKind | null;
  unit: string;
  target: number;
  /** Starting point for `latest`, which also says whether up or down is progress. */
  baseline: number | null;
  startsOn: DateKey;
  endsOn: DateKey | null;
}

export interface GoalActivity extends Entity {
  goalId: string;
  activityId: string;
}

export interface GoalStep extends Entity {
  goalId: string;
  title: string;
  date: DateKey;
}

/** The user's own event. Islamic dates are worked out, not stored. */
export interface CalendarEvent extends Entity {
  title: string;
  date: DateKey;
  repeats: 'none' | 'yearly' | 'hijri-yearly';
  note: string;
}

/** A Hijri month start the user confirmed or corrected after an announcement. */
export interface HijriStart extends Entity {
  /** `YYYY-MM`, Hijri. */
  month: string;
  startsOn: DateKey;
}

export type FastType =
  | 'ramadan'
  | 'qada'
  | 'arafah'
  | 'tasua'
  | 'asyura'
  | 'ayyamul-bidh'
  | 'syawal'
  | 'monday-thursday'
  | 'voluntary'
  | 'other';

export interface FastingRecord extends Entity {
  date: DateKey;
  type: FastType;
  /** Name for `other`. */
  label: string;
  status: 'completed' | 'broken';
  note: string;
}

/** Something eaten, however small. Not part of the day's completion. */
export interface Meal extends Entity {
  date: DateKey;
  /** `HH:MM` local time, or null when it isn't known. */
  time: string | null;
  text: string;
  /** The user's own estimate, in kcal. */
  calories?: number | null;
}

/** Settings that follow the account. One row; what belongs to a device stays there. */
export interface Preferences extends Entity {
  /** In kcal, or null for no target. */
  calorieTarget: number | null;
}

export type WishPriority = 'low' | 'medium' | 'high';
export type WishStatus = 'considering' | 'planned' | 'purchased' | 'cancelled';

export interface WishItem extends Entity {
  title: string;
  description: string;
  link: string;
  /** A small JPEG as a data URL, or empty. */
  image: string;
  category: string;
  priority: WishPriority;
  status: WishStatus;
  estimatedCost: number | null;
  actualCost: number | null;
  purchasedOn: DateKey | null;
}

/** Carrying an item forward adds a year. It never copies the item. */
export interface WishYear extends Entity {
  itemId: string;
  year: number;
}

export interface Tables {
  categories: Category;
  activities: Activity;
  schedules: Schedule;
  records: ActivityRecord;
  statuses: ActivityStatus;
  tags: ReflectionTag;
  reflections: DailyReflection;
  goals: Goal;
  goalActivities: GoalActivity;
  goalSteps: GoalStep;
  events: CalendarEvent;
  hijriStarts: HijriStart;
  fasts: FastingRecord;
  wishes: WishItem;
  wishYears: WishYear;
  meals: Meal;
  preferences: Preferences;
}
export type TableName = keyof Tables;

export type OccurrenceStatus =
  | 'upcoming'
  | 'pending'
  | 'overdue'
  | 'completed'
  | 'missed'
  | 'skipped';
