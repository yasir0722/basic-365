import { addDays, dateKey, timeKey, toMoment, weekDates } from './dates';
import { readAll, TABLES, whenOutdated, write, type Change, type Snapshot } from './db';
import { goalProgress, type GoalProgress } from './goals';
import type { Completion } from './heatmap';
import { HijriCalendar } from './hijri';
import { byTime, frequentMeals } from './meals';
import { eventFallsOn, presetEvents } from './observances';
import {
  defaultRule,
  isDueOn,
  occurrenceStatus,
  pastDueDates,
  sameRule,
  scheduleOn,
} from './schedule';
import { isOpen, type WishView } from './wishlist';
import { isJumaat, isKahfi, solatTime } from './names';
import { JUMAAT_TAGS, KAHFI_TAGS, PRAYER_TAGS, ZOHOR_TAG, SEED_CATEGORIES, SEED_TAGS, type Template } from './templates';
import type {
  Activity,
  ActivityRecord,
  ActivityStatus,
  CalendarEvent,
  Meal,
  DateKey,
  Entity,
  FastingRecord,
  Goal,
  GoalStep,
  Measure,
  OccurrenceStatus,
  ReflectionTag,
  Schedule,
  ScheduleRule,
  TableName,
  Tables,
  WishItem,
} from './types';

export interface Occurrence {
  activity: Activity;
  schedule: Schedule;
  date: DateKey;
  status: OccurrenceStatus;
  records: ActivityRecord[];
}

export interface WeeklyProgress {
  activity: Activity;
  target: number;
  done: number;
  records: ActivityRecord[];
}

export interface RecordInput {
  activityId: string;
  date: DateKey;
  time: string;
  values: ActivityRecord['values'];
  tagIds: string[];
  note: string;
}

type Reflection = Tables['reflections'];
export type GoalInput = Omit<Goal, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>;

export interface GoalView {
  goal: Goal;
  activities: Activity[];
  steps: GoalStep[];
  progress: GoalProgress;
}

const empty = (): Snapshot => ({
  categories: [],
  activities: [],
  schedules: [],
  records: [],
  statuses: [],
  tags: [],
  reflections: [],
  goals: [],
  goalActivities: [],
  goalSteps: [],
  events: [],
  hijriStarts: [],
  fasts: [],
  wishes: [],
  wishYears: [],
  meals: [],
  preferences: [],
});

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    const list = map.get(k);
    if (list) list.push(row);
    else map.set(k, [row]);
  }
  return map;
}

/** The list now, with only the changes the user made to the one they saw. */
const applied = <T>(now: T[], seen: T[], wanted: T[]) => [
  ...now.filter((x) => wanted.includes(x) || !seen.includes(x)),
  ...wanted.filter((x) => !now.includes(x) && !seen.includes(x)),
];

/** The same on every device, so there is only ever one. */
const PREFERENCES = 'preferences';

const slot = (activityId: string, date: DateKey) => `${activityId}:${date}`;

const created = (id: string = crypto.randomUUID()) => {
  const at = new Date().toISOString();
  return { id, createdAt: at, updatedAt: at, deletedAt: null };
};
const touched = <T extends object>(row: T) => ({ ...row, updatedAt: new Date().toISOString() });
const removed = <T extends object>(row: T) => {
  const at = new Date().toISOString();
  return { ...row, updatedAt: at, deletedAt: at };
};

/** Everything the interface shows, held in memory and mirrored to IndexedDB. */
export class Store {
  ready = $state(false);
  /** Another window runs a newer version, so nothing can be saved here until it reloads. */
  outdated = $state(false);
  now = $state.raw(new Date());
  #data = $state.raw<Snapshot>(empty());
  #channel: BroadcastChannel | null = null;

  today = $derived(dateKey(this.now));

  categories = $derived(this.#live('categories'));
  activities = $derived(
    this.#live('activities').sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
  );
  activeActivities = $derived(this.activities.filter((a) => !a.archived));
  tags = $derived(this.#live('tags'));

  #activityById = $derived(new Map(this.activities.map((a) => [a.id, a])));
  #categoryById = $derived(new Map(this.categories.map((c) => [c.id, c])));
  #tagById = $derived(new Map(this.tags.map((t) => [t.id, t])));
  #schedules = $derived(groupBy(this.#live('schedules'), (s) => s.activityId));
  #records = $derived(this.#live('records').sort((a, b) => a.at.localeCompare(b.at)));
  #recordsByActivity = $derived(groupBy(this.#records, (r) => r.activityId));
  #recordsByDate = $derived(groupBy(this.#records, (r) => r.date));
  #recordsBySlot = $derived(groupBy(this.#records, (r) => slot(r.activityId, r.date)));
  #statusBySlot = $derived(
    new Map(this.#live('statuses').map((s) => [slot(s.activityId, s.date), s])),
  );
  #reflectionByDate = $derived(new Map(this.#live('reflections').map((r) => [r.date, r])));

  #goalLinks = $derived(groupBy(this.#live('goalActivities'), (l) => l.goalId));
  #goalSteps = $derived(
    groupBy(
      this.#live('goalSteps').sort(
        (a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt),
      ),
      (s) => s.goalId,
    ),
  );

  goals: GoalView[] = $derived(
    this.#live('goals')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((goal) => {
        const activities = (this.#goalLinks.get(goal.id) ?? []).flatMap(
          (l) => this.activity(l.activityId) ?? [],
        );
        const steps = this.#goalSteps.get(goal.id) ?? [];
        return { goal, activities, steps, progress: this.progressOf(goal, activities, steps) };
      }),
  );

  #hijriStarts = $derived(new Map(this.#live('hijriStarts').map((h) => [h.month, h])));
  hijri = $derived(
    new HijriCalendar(new Map([...this.#hijriStarts].map(([month, h]) => [month, h.startsOn]))),
  );
  events = $derived(this.#live('events'));
  /** Newest first. */
  fasts = $derived(this.#live('fasts').sort((a, b) => b.date.localeCompare(a.date)));
  #fastByDate = $derived(new Map(this.fasts.map((f) => [f.date, f])));

  #meals = $derived(this.#live('meals'));
  #mealsByDate = $derived(groupBy(this.#meals.toSorted(byTime), (m) => m.date));
  frequentMeals = $derived(frequentMeals(this.#meals, this.today));

  #preferences = $derived(this.#live('preferences').find((p) => p.id === PREFERENCES));
  calorieTarget = $derived(this.#preferences?.calorieTarget ?? null);

  /** The five daily prayers that the user keeps track of by day, in order. */
  solat = $derived(
    this.activeActivities
      .flatMap((activity) => {
        const usual = solatTime(activity);
        const schedule = this.scheduleOf(activity.id);
        if (!usual || (schedule?.kind !== 'daily' && schedule?.kind !== 'weekdays')) return [];
        const reminds = !!schedule.time && (activity.remindBefore ?? null) !== null;
        return { activity, schedule, usual, reminds };
      })
      .sort((a, b) => a.usual.time!.localeCompare(b.usual.time!)),
  );

  #wishYears = $derived(groupBy(this.#live('wishYears'), (y) => y.itemId));
  wishes: WishView[] = $derived(
    this.#live('wishes').map((item) => ({
      item,
      years: (this.#wishYears.get(item.id) ?? []).map((y) => y.year).sort((a, b) => a - b),
    })),
  );

  /** Earlier days still waiting for an answer, newest day first. */
  overdue = $derived.by(() => {
    const days = new Map<DateKey, Occurrence[]>();
    for (const activity of this.activeActivities) {
      const schedules = this.#schedules.get(activity.id) ?? [];
      for (const schedule of schedules) {
        for (const date of pastDueDates(schedule, this.today)) {
          if (scheduleOn(schedules, date) !== schedule) continue;
          const occurrence = this.#occurrence(activity, schedule, date);
          if (occurrence.status !== 'overdue') continue;
          const list = days.get(date);
          if (list) list.push(occurrence);
          else days.set(date, [occurrence]);
        }
      }
    }
    return [...days].sort(([a], [b]) => b.localeCompare(a)).map(([date, items]) => ({ date, items }));
  });

  #live<T extends TableName>(table: T): Tables[T][] {
    return (this.#data[table] as Tables[T][]).filter((row) => !row.deletedAt);
  }

  async load() {
    let data = await readAll();
    const have = {
      categories: new Set(data.categories.map((c) => c.id)),
      tags: new Set(data.tags.map((t) => t.id)),
    };
    const seeds: Change[] = [
      ...SEED_CATEGORIES.filter((c) => !have.categories.has(c.id)).map(
        (row): Change => ({ table: 'categories', row }),
      ),
      ...SEED_TAGS.filter((t) => !have.tags.has(t.id)).map((row): Change => ({ table: 'tags', row })),
    ];
    if (seeds.length) {
      await write(seeds);
      data = await readAll();
    }
    this.#data = data;
    this.ready = true;
  }

  /** Picks up changes written by sync or another tab. */
  async reload() {
    this.#data = await readAll();
  }

  /** Called after every change made here. */
  onchange: () => void = () => {};

  /** Tells other tabs that the database changed. */
  announce = () => this.#channel?.postMessage('changed');

  /** Brings back a version that lost a clash with another device. */
  useVersion = (table: TableName, row: Entity) =>
    this.#commit([{ table, row: touched(row) } as Change]);

  /** One stored row, deleted or not. */
  row = (table: TableName, id: string): Entity | undefined =>
    (this.#data[table] as Entity[]).find((r) => r.id === id);

  /** Keeps the clock current and follows changes made in other tabs. */
  watch() {
    whenOutdated(() => (this.outdated = true));
    const tick = () => (this.now = new Date());
    const timer = setInterval(tick, 20_000);
    // Reading while hidden could leave the data locked if the phone suspends this page.
    let outdated = false;
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      tick();
      if (outdated) this.reload();
      outdated = false;
    };
    document.addEventListener('visibilitychange', onVisible);
    this.#channel = new BroadcastChannel('basic365');
    this.#channel.onmessage = () => {
      if (document.visibilityState === 'visible') this.reload();
      else outdated = true;
    };
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      this.#channel?.close();
      this.#channel = null;
    };
  }

  async #commit(changes: Change[]) {
    if (changes.length === 0) return;
    const stored = await write(changes);
    const next = { ...this.#data };
    for (const table of TABLES) {
      const rows = stored.filter((c) => c.table === table).map((c) => c.row);
      if (rows.length === 0) continue;
      const byId = new Map<string, unknown>(next[table].map((r) => [r.id, r]));
      for (const row of rows) byId.set(row.id, row);
      Object.assign(next, { [table]: [...byId.values()] });
    }
    this.#data = next;
    this.now = new Date();
    this.announce();
    this.onchange();
    return stored;
  }

  // Reading

  activity = (id: string) => this.#activityById.get(id);
  categoryName = (id: string) => this.#categoryById.get(id)?.name ?? 'Uncategorised';
  tag = (id: string) => this.#tagById.get(id);
  reflection = (date: DateKey) => this.#reflectionByDate.get(date)?.text ?? '';
  recordsOf = (activityId: string) => this.#recordsByActivity.get(activityId) ?? [];
  recordsFor = (activityId: string, date: DateKey) =>
    this.#recordsBySlot.get(slot(activityId, date)) ?? [];

  goal = (id: string) => this.goals.find((g) => g.goal.id === id);

  /** Also works for a goal still being written, to preview it. */
  progressOf(goal: GoalInput, activities: Activity[], steps: GoalStep[] = []): GoalProgress {
    const records = activities
      .flatMap((a) => this.recordsOf(a.id))
      .sort((a, b) => a.at.localeCompare(b.at));
    return goalProgress(goal, records, steps, this.today);
  }

  scheduleOf(activityId: string, date: DateKey = this.today) {
    const schedules = this.#schedules.get(activityId) ?? [];
    // Archiving closes every schedule, so an open one was made on another device at the same time.
    return scheduleOn(this.activity(activityId)?.archived ? schedules.filter((s) => s.endsOn) : schedules, date);
  }

  /** The tags to offer, and any in `chosen` so they can be taken off again. */
  tagsFor(activity: Activity, date: DateKey, chosen: string[] = []): ReflectionTag[] {
    const jumaat = isJumaat(activity, date, chosen);
    const kahfi = isKahfi(activity);
    const hidden = [
      ZOHOR_TAG,
      ...(jumaat ? [] : JUMAAT_TAGS),
      ...(kahfi ? [] : KAHFI_TAGS),
      // The ones about a daily prayer.
      ...(jumaat || kahfi ? PRAYER_TAGS : []),
    ];
    const offered = this.tags.filter(
      (t) => (chosen.includes(t.id) && t.id !== ZOHOR_TAG) || ((!t.categoryId || t.categoryId === activity.categoryId) && !hidden.includes(t.id)),
    );
    // The ones made for the day come first.
    return offered.sort((a, b) => Number(JUMAAT_TAGS.includes(b.id)) - Number(JUMAAT_TAGS.includes(a.id)));
  }

  #occurrence(activity: Activity, schedule: Schedule, date: DateKey): Occurrence {
    const records = this.recordsFor(activity.id, date);
    const decision = this.#statusBySlot.get(slot(activity.id, date))?.status;
    return {
      activity,
      schedule,
      date,
      records,
      status: occurrenceStatus(schedule, date, records.length > 0, decision, this.now),
    };
  }

  occurrencesOn(date: DateKey): Occurrence[] {
    const list: Occurrence[] = [];
    for (const activity of this.activities) {
      const schedule = this.scheduleOf(activity.id, date);
      if (schedule && isDueOn(schedule, date)) {
        list.push(this.#occurrence(activity, schedule, date));
      }
    }
    // Timed activities in order, then the ones without a time.
    return list.sort((a, b) =>
      (a.schedule.time ?? '99').localeCompare(b.schedule.time ?? '99'),
    );
  }

  /** Null when nothing was scheduled, which is different from completing none. */
  completionOn(date: DateKey): { done: number; total: number } | null {
    const list = this.occurrencesOn(date);
    if (list.length === 0) return null;
    return { done: list.filter((o) => o.status === 'completed').length, total: list.length };
  }

  /** Like `completionOn`, for one category, and cheap enough for a whole year. */
  dayCompletion(date: DateKey, categoryId = ''): Completion | null {
    let done = 0;
    let total = 0;
    for (const activity of this.activities) {
      if (categoryId && activity.categoryId !== categoryId) continue;
      const schedule = this.scheduleOf(activity.id, date);
      if (!schedule || !isDueOn(schedule, date)) continue;
      total++;
      if (this.recordsFor(activity.id, date).length) done++;
    }
    return total ? { done, total } : null;
  }

  weeklyOn(date: DateKey): WeeklyProgress[] {
    const week = weekDates(date);
    const list: WeeklyProgress[] = [];
    for (const activity of this.activities) {
      const schedule = this.scheduleOf(activity.id, date);
      if (schedule?.kind !== 'weekly-target') continue;
      list.push({
        activity,
        target: schedule.target,
        done: week.reduce((n, d) => n + this.recordsFor(activity.id, d).length, 0),
        records: this.recordsFor(activity.id, date),
      });
    }
    return list;
  }

  /** Records on a date that belong to no scheduled or weekly activity. */
  extrasOn(date: DateKey): { activity: Activity; records: ActivityRecord[] }[] {
    const extras: { activity: Activity; records: ActivityRecord[] }[] = [];
    for (const [id, records] of groupBy(this.#recordsByDate.get(date) ?? [], (r) => r.activityId)) {
      const activity = this.activity(id);
      if (!activity) continue;
      const schedule = this.scheduleOf(id, date);
      if (schedule && (schedule.kind === 'weekly-target' || isDueOn(schedule, date))) continue;
      extras.push({ activity, records });
    }
    return extras;
  }

  // Activities

  #newSchedule(activityId: string, rule: ScheduleRule): Schedule {
    return {
      ...created(),
      activityId,
      kind: rule.kind,
      days: [...rule.days],
      // An emptied box for a schedule that doesn't use it would be refused by the server.
      target: rule.kind === 'weekly-target' || Number.isInteger(rule.target) ? rule.target : defaultRule().target,
      time: rule.kind === 'daily' || rule.kind === 'weekdays' ? rule.time : null,
      windowMinutes: rule.windowMinutes,
      startsOn: this.today,
      endsOn: null,
    };
  }

  /** Ends current schedules so nothing is due from today on. */
  #closeSchedules(activityId: string): Change[] {
    return (this.#schedules.get(activityId) ?? [])
      .filter((s) => !s.endsOn || s.endsOn >= this.today)
      .map((s) => ({
        table: 'schedules',
        row:
          s.startsOn >= this.today ? removed(s) : touched({ ...s, endsOn: addDays(this.today, -1) }),
      }));
  }

  async addActivities(
    items: {
      name: string;
      categoryId: string;
      measures: Measure[];
      rule: ScheduleRule;
      remindBefore?: number | null;
      jumaat?: boolean;
    }[],
  ) {
    this.now = new Date();
    const base = Date.now();
    const changes: Change[] = [];
    const ids: string[] = [];
    items.forEach(({ name, categoryId, measures, rule, remindBefore = null, jumaat }, i) => {
      // Spread creation times so a batch keeps its order.
      const row: Activity = {
        ...created(),
        createdAt: new Date(base + i).toISOString(),
        name: name.trim(),
        categoryId,
        measures,
        archived: false,
        remindBefore,
        ...(jumaat === undefined ? {} : { jumaat }),
      };
      ids.push(row.id);
      changes.push({ table: 'activities', row });
      changes.push({ table: 'schedules', row: this.#newSchedule(row.id, rule) });
    });
    await this.#commit(changes);
    return ids;
  }

  addTemplates(templates: Template[]) {
    return this.addActivities(templates.map((t) => ({ ...t, measures: t.measures() })));
  }

  async updateActivity(
    id: string,
    input: {
      name: string;
      categoryId: string;
      measures: Measure[];
      rule: ScheduleRule;
      remindBefore?: number | null;
      jumaat?: boolean | null;
    },
    /** What the form showed when it opened. */
    seen?: { activity: Activity; rule?: ScheduleRule },
  ) {
    const activity = this.activity(id);
    if (!activity) return;
    this.now = new Date();
    const { name, categoryId, measures, rule, remindBefore = activity.remindBefore, jumaat = activity.jumaat } = input;
    const changes: Change[] = [
      {
        table: 'activities',
        row: touched({ ...(seen?.activity ?? activity), name: name.trim(), categoryId, measures, remindBefore, ...(jumaat == null ? {} : { jumaat }) }),
        from: seen?.activity,
      },
    ];
    const next = this.#newSchedule(id, rule);
    const current = this.scheduleOf(id);
    const untouched = seen?.rule && sameRule(seen.rule, next);
    if (!activity.archived && !untouched && !(current && sameRule(current, next))) {
      changes.push(...this.#closeSchedules(id), { table: 'schedules', row: next });
    }
    await this.#commit(changes);
  }

  /** Turns on the prayers' missing reminders, keeping times the user chose, or turns all of them off. */
  async setSolatReminders(on: boolean) {
    this.now = new Date();
    const changes: Change[] = [];
    for (const { activity, schedule, usual, reminds } of this.solat) {
      if (reminds === on) continue;
      changes.push({ table: 'activities', row: touched({ ...activity, remindBefore: on ? 0 : null }) });
      const ours = schedule.time === usual.time && schedule.windowMinutes === usual.windowMinutes;
      const { time, windowMinutes } = defaultRule();
      const rule = on && !schedule.time ? usual : !on && ours ? { time, windowMinutes } : null;
      if (rule) {
        const row = this.#newSchedule(activity.id, { ...schedule, ...rule });
        changes.push(...this.#closeSchedules(activity.id), { table: 'schedules', row });
      }
    }
    await this.#commit(changes);
  }

  async setArchived(id: string, archived: boolean) {
    const activity = this.activity(id);
    if (!activity || activity.archived === archived) return;
    this.now = new Date();
    const changes: Change[] = [{ table: 'activities', row: touched({ ...activity, archived }) }];
    if (archived) changes.push(...this.#closeSchedules(id));
    else {
      const last = this.lastSchedule(id);
      if (last) changes.push(...this.#closeSchedules(id), { table: 'schedules', row: this.#newSchedule(id, last) });
    }
    await this.#commit(changes);
  }

  /** The latest rule, including one closed by archiving on the day it began. */
  lastSchedule(id: string): Schedule | undefined {
    return this.#data.schedules
      .filter((s) => s.activityId === id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .at(-1);
  }

  async deleteActivity(id: string) {
    const activity = this.activity(id);
    if (!activity) return;
    await this.#commit([
      { table: 'activities', row: removed(activity) },
      ...(this.#schedules.get(id) ?? []).map(
        (s): Change => ({ table: 'schedules', row: removed(s) }),
      ),
      ...this.recordsOf(id).map((r): Change => ({ table: 'records', row: removed(r) })),
      ...this.#live('statuses')
        .filter((s) => s.activityId === id)
        .map((s): Change => ({ table: 'statuses', row: removed(s) })),
      ...this.#live('goalActivities')
        .filter((l) => l.activityId === id)
        .map((l): Change => ({ table: 'goalActivities', row: removed(l) })),
    ]);
  }

  async addCategory(name: string) {
    const label = name.trim();
    const existing = this.categories.find((c) => c.name.toLowerCase() === label.toLowerCase());
    if (existing) return existing.id;
    const row = { ...created(), name: label };
    await this.#commit([{ table: 'categories', row }]);
    return row.id;
  }

  // Goals

  /** `seen` holds the activities the form opened with. */
  async saveGoal(input: GoalInput, chosen: string[], existing?: Goal, seen?: string[]) {
    const row: Goal = {
      ...(existing ? touched(existing) : created()),
      ...input,
      title: input.title.trim(),
    };
    const links = this.#goalLinks.get(row.id) ?? [];
    const linked = links.map((l) => l.activityId);
    const activityIds = applied(linked, seen ?? linked, chosen);
    await this.#commit([
      { table: 'goals', row, from: existing },
      ...links
        .filter((l) => !activityIds.includes(l.activityId))
        .map((l): Change => ({ table: 'goalActivities', row: removed(l) })),
      ...activityIds
        .filter((id) => !links.some((l) => l.activityId === id))
        .map(
          (activityId): Change => ({
            table: 'goalActivities',
            // One row per pair, so linking again revives the same one.
            row: { ...created(slot(row.id, activityId)), goalId: row.id, activityId },
          }),
        ),
    ]);
    return row.id;
  }

  async deleteGoal(id: string) {
    const view = this.goal(id);
    if (!view) return;
    await this.#commit([
      { table: 'goals', row: removed(view.goal) },
      ...(this.#goalLinks.get(id) ?? []).map(
        (l): Change => ({ table: 'goalActivities', row: removed(l) }),
      ),
      ...view.steps.map((s): Change => ({ table: 'goalSteps', row: removed(s) })),
    ]);
  }

  async addStep(goalId: string, title: string, date: DateKey) {
    const row: GoalStep = { ...created(), goalId, title: title.trim(), date };
    await this.#commit([{ table: 'goalSteps', row }]);
    return row;
  }

  deleteStep = (step: GoalStep) => this.#commit([{ table: 'goalSteps', row: removed(step) }]);
  restoreStep = (step: GoalStep) =>
    this.#commit([{ table: 'goalSteps', row: touched({ ...step, deletedAt: null }) }]);

  // Wishlist

  wish = (id: string) => this.wishes.find((w) => w.item.id === id);

  #yearChanges(itemId: string, years: number[]): Change[] {
    const links = this.#wishYears.get(itemId) ?? [];
    return [
      ...links
        .filter((l) => !years.includes(l.year))
        .map((l): Change => ({ table: 'wishYears', row: removed(l) })),
      ...years
        .filter((y) => !links.some((l) => l.year === y))
        .map(
          (year): Change => ({
            table: 'wishYears',
            row: { ...created(`${itemId}:${year}`), itemId, year },
          }),
        ),
    ];
  }

  /** Only a title is needed; everything else can wait. */
  async addWish(title: string, year: number | null) {
    const row: WishItem = {
      ...created(),
      title: title.trim(),
      description: '',
      link: '',
      image: '',
      category: '',
      priority: 'medium',
      status: 'considering',
      estimatedCost: null,
      actualCost: null,
      purchasedOn: null,
    };
    await this.#commit([
      { table: 'wishes', row },
      ...this.#yearChanges(row.id, year === null ? [] : [year]),
    ]);
    return row;
  }

  /** `seen` holds the years the form opened with. */
  async saveWish(existing: WishItem, input: Omit<WishItem, keyof Entity>, chosen: number[], seen?: number[]) {
    const purchased = input.status === 'purchased';
    const row: WishItem = {
      ...touched({ ...existing, ...input }),
      title: input.title.trim(),
      description: input.description.trim(),
      category: input.category.trim(),
      purchasedOn: purchased ? (input.purchasedOn ?? this.today) : null,
    };
    const now = this.wish(existing.id)?.years ?? [];
    const years = applied(now, seen ?? now, chosen);
    // Something bought in a year belongs on that year's list.
    const bought = row.purchasedOn ? [Number(row.purchasedOn.slice(0, 4))] : [];
    await this.#commit([
      { table: 'wishes', row, from: existing },
      ...this.#yearChanges(row.id, [...new Set([...years, ...bought])]),
    ]);
    return row;
  }

  /** Adds a later year to unfinished items. Returns the ones it changed. */
  async carryForward(views: WishView[], year: number) {
    const moving = views.filter((v) => isOpen(v.item) && !v.years.includes(year));
    await this.#commit(moving.flatMap((v) => this.#yearChanges(v.item.id, [...v.years, year])));
    return moving;
  }

  async undoCarry(views: WishView[]) {
    await this.#commit(views.flatMap((v) => this.#yearChanges(v.item.id, v.years)));
  }

  async deleteWish({ item }: WishView) {
    await this.#commit([
      { table: 'wishes', row: removed(item) },
      ...this.#yearChanges(item.id, []),
    ]);
  }

  async restoreWish({ item, years }: WishView) {
    await this.#commit([
      { table: 'wishes', row: touched({ ...item, deletedAt: null }) },
      ...this.#yearChanges(item.id, years),
    ]);
  }

  // Calendar and fasting

  fast = (date: DateKey) => this.#fastByDate.get(date);
  isConfirmed = (month: string) => this.#hijriStarts.has(month);

  eventsOn(date: DateKey): { title: string; own?: CalendarEvent }[] {
    const on = (d: DateKey) => this.hijri.on(d);
    return [
      ...presetEvents(on(date)).map((title) => ({ title })),
      ...this.events
        .filter((e) => eventFallsOn(e, date, on))
        .map((own) => ({ title: own.title, own })),
    ];
  }

  async saveEvent(
    input: Pick<CalendarEvent, 'title' | 'date' | 'repeats' | 'note'>,
    existing?: CalendarEvent,
  ) {
    const row: CalendarEvent = {
      ...(existing ? touched(existing) : created()),
      ...input,
      title: input.title.trim(),
      note: input.note.trim(),
    };
    await this.#commit([{ table: 'events', row, from: existing }]);
    return row;
  }

  deleteEvent = (event: CalendarEvent) =>
    this.#commit([{ table: 'events', row: removed(event) }]);
  restoreEvent = (event: CalendarEvent) =>
    this.#commit([{ table: 'events', row: touched({ ...event, deletedAt: null }) }]);

  /** Null goes back to the published or estimated date. */
  async setHijriStart(month: string, startsOn: DateKey | null) {
    const existing = this.#hijriStarts.get(month);
    if (startsOn) {
      const row = { ...(existing ? touched(existing) : created(month)), month, startsOn };
      await this.#commit([{ table: 'hijriStarts', row }]);
    } else if (existing) {
      await this.#commit([{ table: 'hijriStarts', row: removed(existing) }]);
    }
  }

  /** `seen` is the fast the form opened with, or null when there was none. */
  async saveFast(
    input: Pick<FastingRecord, 'date' | 'type' | 'label' | 'status' | 'note'>,
    seen?: FastingRecord | null,
  ) {
    const existing = seen === undefined ? this.#fastByDate.get(input.date) : seen;
    // There is one fast in a day, so the date identifies it.
    const row: FastingRecord = {
      ...(existing ? touched(existing) : created(input.date)),
      ...input,
      label: input.type === 'other' ? input.label.trim() : '',
      note: input.note.trim(),
    };
    await this.#commit([{ table: 'fasts', row, from: seen }]);
    return row;
  }

  deleteFast = (fast: FastingRecord) => this.#commit([{ table: 'fasts', row: removed(fast) }]);
  restoreFast = (fast: FastingRecord) =>
    this.#commit([{ table: 'fasts', row: touched({ ...fast, deletedAt: null }) }]);

  // Meals

  mealsOn = (date: DateKey) => this.#mealsByDate.get(date) ?? [];

  async saveMeal(input: Pick<Meal, 'date' | 'time' | 'text' | 'calories'>, existing?: Meal) {
    const row: Meal = { ...(existing ? touched(existing) : created()), ...input, text: input.text.trim() };
    await this.#commit([{ table: 'meals', row, from: existing }]);
    return row;
  }

  deleteMeal = (meal: Meal) => this.#commit([{ table: 'meals', row: removed(meal) }]);
  restoreMeal = (meal: Meal) =>
    this.#commit([{ table: 'meals', row: touched({ ...meal, deletedAt: null }) }]);

  /** Null for no target. */
  async setCalorieTarget(calorieTarget: number | null) {
    const existing = this.#preferences;
    if (calorieTarget === this.calorieTarget) return;
    const row = { ...(existing ? touched(existing) : created(PREFERENCES)), calorieTarget };
    await this.#commit([{ table: 'preferences', row }]);
  }

  // Records

  async saveRecord(input: RecordInput, existing?: ActivityRecord) {
    const { time, ...fields } = input;
    // An untouched time stays exactly as recorded, wherever it is edited.
    const sameTime = existing && existing.date === input.date && timeKey(new Date(existing.at)) === time;
    const row: ActivityRecord = {
      ...(existing ? touched(existing) : created()),
      ...fields,
      note: fields.note.trim(),
      at: sameTime ? existing.at : toMoment(input.date, time).toISOString(),
      timezone: sameTime ? existing.timezone : Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
    // Doing the activity replaces an earlier "missed" or "skipped".
    const decision = this.#statusBySlot.get(slot(input.activityId, input.date));
    await this.#commit([
      { table: 'records', row, from: existing },
      ...(decision ? [{ table: 'statuses', row: removed(decision) } as Change] : []),
    ]);
    return row;
  }

  deleteRecord = (record: ActivityRecord) =>
    this.#commit([{ table: 'records', row: removed(record) }]);

  /** What the user decided about a day, before a record replaces it. */
  decisionOn = (activityId: string, date: DateKey) => this.#statusBySlot.get(slot(activityId, date));

  /** Takes back a new record, and brings back the decision it replaced. */
  undoRecord = (record: ActivityRecord, decision?: ActivityStatus) =>
    this.#commit([
      { table: 'records', row: removed(record) },
      ...(decision ? [{ table: 'statuses', row: touched(decision) } as Change] : []),
    ]);

  restoreRecord = (record: ActivityRecord) =>
    this.#commit([{ table: 'records', row: touched({ ...record, deletedAt: null }) }]);

  async setStatus(
    items: { activityId: string; date: DateKey }[],
    status: ActivityStatus['status'] | null,
  ) {
    const changes: Change[] = [];
    for (const { activityId, date } of items) {
      const existing = this.#statusBySlot.get(slot(activityId, date));
      if (status) {
        // One row per activity and day, even when two devices decide separately.
        const row = existing ? touched(existing) : created(slot(activityId, date));
        changes.push({ table: 'statuses', row: { ...row, activityId, date, status } });
      } else if (existing) {
        changes.push({ table: 'statuses', row: removed(existing) });
      }
    }
    await this.#commit(changes);
  }

  async addTag(label: string, kind: ReflectionTag['kind'], categoryId: string | null) {
    const text = label.trim();
    const existing = this.tags.find(
      (t) =>
        t.kind === kind &&
        t.label.toLowerCase() === text.toLowerCase() &&
        (!t.categoryId || t.categoryId === categoryId),
    );
    if (existing) return existing.id;
    const row = { ...created(), label: text, kind, categoryId };
    await this.#commit([{ table: 'tags', row }]);
    return row.id;
  }

  /** The stored reflection, even a cleared one, to build an edit on. */
  reflectionRow = (date: DateKey) => (this.row('reflections', date) as Reflection | undefined) ?? null;

  /** Saves an edit that started from `from`. Returns what is stored now. */
  async saveReflection(date: DateKey, text: string, from = this.reflectionRow(date)): Promise<Reflection | null> {
    const value = text.trim();
    const before = from && !from.deletedAt ? from : null;
    if (value === (before?.text ?? '')) return from;
    const row: Reflection =
      !value && before
        ? removed(before)
        : { ...(from ? touched({ ...from, deletedAt: null }) : created(date)), date, text: value };
    const stored = await this.#commit([{ table: 'reflections', row, from }]);
    return stored?.[0].row as Reflection;
  }

  exportData() {
    return {
      app: 'basic-365',
      format: 1,
      exportedAt: new Date().toISOString(),
      data: Object.fromEntries(TABLES.map((t) => [t, this.#live(t)])),
    };
  }
}

export const store = new Store();
