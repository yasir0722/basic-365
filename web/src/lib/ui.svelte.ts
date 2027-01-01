import { timeKey } from './dates';
import { Outdated, StorageBusy } from './db';
import { isKahfi, nameOn } from './names';
import { store } from './store.svelte';
import type { Activity, ActivityRecord, DateKey, FastingRecord } from './types';

interface Toast {
  text: string;
  actions: { label: string; run: () => void }[];
  /** Also shown inside an open sheet, which would cover it. */
  inSheet?: boolean;
}

class Ui {
  path = $state(location.hash.slice(1) || '/');
  sheet = $state.raw<{ activity: Activity; date: DateKey; record?: ActivityRecord } | null>(null);
  toast = $state.raw<Toast | null>(null);
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    addEventListener('hashchange', () => {
      this.path = location.hash.slice(1) || '/';
      this.sheet = null;
      scrollTo(0, 0);
    });
  }

  go(path: string, replace = false) {
    if (replace) location.replace(`#${path}`);
    else location.hash = path;
  }

  say(text: string, actions: Toast['actions'] = [], inSheet = false) {
    clearTimeout(this.#timer);
    this.toast = { text, actions, inSheet };
    this.#timer = setTimeout(() => (this.toast = null), inSheet ? 12_000 : actions.length ? 7000 : 4000);
  }

  hush() {
    clearTimeout(this.#timer);
    this.toast = null;
  }

  open(activity: Activity, date: DateKey, record?: ActivityRecord) {
    this.hush();
    this.sheet = { activity, date, record };
  }
}

export const ui = new Ui();

/** Runs a change and tells the user if it could not be saved. */
export async function attempt<T>(work: () => Promise<T>): Promise<T | undefined> {
  let notice: Toast | null = null;
  const slow = setTimeout(() => {
    ui.say('Still saving…', [], true);
    notice = ui.toast;
  }, 1000);
  try {
    const result = await work();
    if (notice && ui.toast === notice) ui.hush();
    return result;
  } catch (error) {
    console.error(error);
    ui.say(
      error instanceof Outdated
        ? 'That wasn’t saved, because Basic 365 was updated in another window. Copy what you typed, then reload this page.'
        : error instanceof StorageBusy
        ? 'That wasn’t saved, because another Basic 365 window or tab is using your data. Close the others, then try again.'
        : 'That wasn’t saved. Your browser’s storage may be full or blocked.',
      [],
      true,
    );
  } finally {
    clearTimeout(slow);
  }
}

const running = new Set<string>();
/** Like `attempt`, for adding something: taps while it is still being saved don't add it again. */
export async function attemptOnce<T>(what: string, work: () => Promise<T>): Promise<T | undefined> {
  if (running.has(what)) return;
  running.add(what);
  try {
    return await attempt(work);
  } finally {
    running.delete(what);
  }
}

/** Call before a change; the result then names any goals the change reached. */
export function watchGoals() {
  const reached = () => store.goals.filter((v) => v.progress.achievedOn);
  const before = new Set(reached().map((v) => v.goal.id));
  return () => {
    const titles = reached().filter((v) => !before.has(v.goal.id)).map((v) => v.goal.title);
    return titles.length ? `. Goal reached: ${titles.join(', ')}` : '';
  };
}

/** The likeliest time for a new record: now, or the scheduled time on past days. */
export const suggestedTime = (activity: Activity, date: DateKey) =>
  date === store.today ? timeKey(new Date()) : (store.scheduleOf(activity.id, date)?.time ?? '12:00');

export function removeWithUndo(record: ActivityRecord, name: string) {
  return attempt(async () => {
    await store.deleteRecord(record);
    ui.say(`${name} record removed`, [
      { label: 'Undo', run: () => attempt(() => store.restoreRecord(record)) },
    ]);
  });
}

export function removeFastWithUndo(fast: FastingRecord) {
  return attempt(async () => {
    await store.deleteFast(fast);
    ui.say('Fast removed', [{ label: 'Undo', run: () => attempt(() => store.restoreFast(fast)) }]);
  });
}

/** Records in one tap when there is nothing to ask; otherwise asks. */
export function quickRecord(activity: Activity, date: DateKey) {
  if (activity.measures.length > 0 || isKahfi(activity)) return ui.open(activity, date);
  return attemptOnce(`record ${activity.id} ${date}`, async () => {
    const news = watchGoals();
    const decision = store.decisionOn(activity.id, date);
    const record = await store.saveRecord({
      activityId: activity.id,
      date,
      time: suggestedTime(activity, date),
      values: [],
      tagIds: [],
      note: '',
    });
    ui.say(`${nameOn(activity, date)} recorded${news()}`, [
      { label: 'Add reflection', run: () => ui.open(activity, date, record) },
      { label: 'Undo', run: () => attempt(() => store.undoRecord(record, decision)) },
    ]);
  });
}

/** Asks the browser not to clear guest data when the device runs low on space. */
export const keepStorage = () => navigator.storage?.persist?.().catch(() => false);
