import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newMeasure } from '../src/lib/measures';
import { defaultRule } from '../src/lib/schedule';
import type { RecordInput, Store as StoreType } from '../src/lib/store.svelte';

let Store: typeof StoreType;
let store: StoreType;

const go = (iso: string) => {
  vi.setSystemTime(new Date(iso));
  store.now = new Date();
};
const reopen = async () => {
  store = new Store();
  await store.load();
};
const record = (activityId: string, over: Partial<RecordInput> = {}) =>
  store.saveRecord({ activityId, date: store.today, time: '09:00', values: [], tagIds: [], note: '', ...over });
const add = async (over = {}) =>
  (await store.addActivities([
    { name: 'Subuh', categoryId: store.categories[0].id, measures: [], rule: defaultRule(), ...over },
  ]))[0];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-21T10:00:00'));
  globalThis.indexedDB = new IDBFactory();
  vi.resetModules();
  ({ Store } = await import('../src/lib/store.svelte'));
  await reopen();
});
afterEach(() => vi.useRealTimers());

describe('store', () => {
  it('seeds once and survives reopening', async () => {
    const id = await add();
    await record(id, { note: ' Good ' });
    const categories = store.categories.length;
    await reopen();
    expect(store.categories).toHaveLength(categories);
    expect(store.recordsOf(id)[0].note).toBe('Good');
    expect(store.completionOn(store.today)).toEqual({ done: 1, total: 1 });
  });

  it('keeps identical records on one day as separate sessions', async () => {
    const distance = newMeasure('distance', 'm');
    const id = await add({ measures: [distance], rule: { ...defaultRule(), kind: 'weekly-target', target: 3 } });
    const values = [{ measureId: distance.id, kind: 'distance' as const, unit: 'm', value: 300 }];
    await record(id, { values });
    await record(id, { values });
    expect(store.recordsFor(id, store.today)).toHaveLength(2);
    expect(store.weeklyOn(store.today)[0]).toMatchObject({ done: 2, target: 3 });
    expect(store.completionOn(store.today)).toBeNull();
  });

  it('keeps unanswered days overdue until they are answered', async () => {
    const id = await add();
    go('2026-12-24T10:00:00');
    expect(store.overdue.map((d) => d.date)).toEqual(['2026-12-23', '2026-12-22', '2026-12-21']);
    await store.setStatus([{ activityId: id, date: '2026-12-23' }], 'missed');
    await store.setStatus([{ activityId: id, date: '2026-12-22' }], 'skipped');
    await record(id, { date: '2026-12-21' });
    expect(store.overdue).toEqual([]);
    expect(store.completionOn('2026-12-23')).toEqual({ done: 0, total: 1 });
  });

  it('replaces a missed status when the activity is recorded, and does not bring it back', async () => {
    const id = await add();
    await store.setStatus([{ activityId: id, date: store.today }], 'missed');
    const saved = await record(id);
    expect(store.occurrencesOn(store.today)[0].status).toBe('completed');
    await store.deleteRecord(saved);
    expect(store.occurrencesOn(store.today)[0].status).toBe('pending');
    await store.restoreRecord(saved);
    expect(store.occurrencesOn(store.today)[0].status).toBe('completed');
  });

  it('can set a status again after clearing it', async () => {
    const id = await add();
    const item = [{ activityId: id, date: store.today }];
    await store.setStatus(item, 'missed');
    await store.setStatus(item, null);
    await store.setStatus(item, 'skipped');
    await reopen();
    expect(store.occurrencesOn(store.today)[0].status).toBe('skipped');
  });

  it('leaves past days alone when a schedule changes', async () => {
    const id = await add();
    go('2026-12-24T10:00:00');
    const { name, categoryId, measures } = store.activity(id)!;
    await store.updateActivity(id, { name, categoryId, measures, rule: { ...defaultRule(), kind: 'none' } });
    expect(store.occurrencesOn('2026-12-22')).toHaveLength(1);
    expect(store.occurrencesOn('2026-12-24')).toHaveLength(0);
  });

  it('stops scheduling archived activities and resumes with the same rule', async () => {
    const id = await add({ rule: { ...defaultRule(), time: '06:00' } });
    await store.setArchived(id, true);
    expect(store.occurrencesOn(store.today)).toHaveLength(0);
    go('2026-12-28T10:00:00');
    expect(store.overdue).toEqual([]);
    await store.setArchived(id, false);
    expect(store.occurrencesOn(store.today)[0].schedule.time).toBe('06:00');
    expect(store.overdue).toEqual([]);
  });

  it('deletes an activity with its history', async () => {
    const id = await add();
    await record(id);
    await store.deleteActivity(id);
    await reopen();
    expect(store.activity(id)).toBeUndefined();
    expect(store.recordsOf(id)).toEqual([]);
    expect(store.occurrencesOn(store.today)).toEqual([]);
  });

  it('stores, edits and clears daily reflections', async () => {
    await store.saveReflection(store.today, 'Calm day');
    await store.saveReflection(store.today, 'Calm, long day');
    expect(store.reflection(store.today)).toBe('Calm, long day');
    await store.saveReflection(store.today, '');
    expect(store.reflection(store.today)).toBe('');
    await store.saveReflection(store.today, 'Again');
    await reopen();
    expect(store.reflection(store.today)).toBe('Again');
  });

  const swimGoal = {
    title: 'Swim', kind: 'total' as const, measure: 'distance' as const, unit: 'km', target: 20,
    baseline: null, startsOn: '2026-12-01', endsOn: null,
  };

  it('feeds one record into several goals', async () => {
    const distance = newMeasure('distance', 'm');
    const id = await add({ measures: [distance] });
    const total = await store.saveGoal(swimGoal, [id]);
    const best = await store.saveGoal({ ...swimGoal, kind: 'best', target: 1 }, [id]);
    await record(id, { values: [{ measureId: distance.id, kind: 'distance', unit: 'm', value: 700 }] });
    await reopen();
    expect(store.goal(total)?.progress.current).toBe(0.7);
    expect(store.goal(best)?.progress.percent).toBe(70);
  });

  it('can unlink and relink an activity, and drops links to deleted ones', async () => {
    const [a, b] = [await add(), await add({ name: 'Zohor' })];
    const id = await store.saveGoal(swimGoal, [a, b]);
    const names = () => store.goal(id)!.activities.map((x) => x.name);
    await store.saveGoal(swimGoal, [a], store.goal(id)!.goal);
    expect(names()).toEqual(['Subuh']);
    await store.saveGoal(swimGoal, [a, b], store.goal(id)!.goal);
    await reopen();
    expect(names().sort()).toEqual(['Subuh', 'Zohor']);
    await store.deleteActivity(b);
    expect(names()).toEqual(['Subuh']);
  });

  it('adds, removes and restores milestone steps, and deletes a goal with them', async () => {
    const id = await store.saveGoal({ ...swimGoal, kind: 'milestone', measure: null, target: 2 }, []);
    const step = await store.addStep(id, ' Book ', store.today);
    expect(store.goal(id)?.steps[0].title).toBe('Book');
    await store.deleteStep(step);
    expect(store.goal(id)?.progress.current).toBeNull();
    await store.restoreStep(step);
    expect(store.goal(id)?.progress.percent).toBe(50);
    await store.deleteGoal(id);
    await reopen();
    expect(store.goals).toEqual([]);
  });
});

describe('heatmap, calendar and fasting', () => {
  it('counts only scheduled activities, by category', async () => {
    const [religion, health] = store.categories;
    const id = await add();
    await add({ categoryId: health.id });
    const extra = await add({ categoryId: health.id, rule: { ...defaultRule(), kind: 'none' } });
    await record(id);
    await record(id);
    await record(extra);
    expect(store.dayCompletion(store.today)).toEqual({ done: 1, total: 2 });
    expect(store.dayCompletion(store.today)).toEqual(store.completionOn(store.today));
    expect(store.dayCompletion(store.today, religion.id)).toEqual({ done: 1, total: 1 });
    expect(store.dayCompletion(store.today, health.id)).toEqual({ done: 0, total: 1 });
    expect(store.dayCompletion('2026-12-20')).toBeNull();
  });

  it('keeps one fast per day and can bring it back', async () => {
    const fast = { date: '2026-12-21', type: 'monday-thursday' as const, label: 'x', status: 'completed' as const, note: '' };
    await store.saveFast(fast);
    await store.saveFast({ ...fast, status: 'broken' });
    await reopen();
    expect(store.fasts).toHaveLength(1);
    const saved = store.fast('2026-12-21')!;
    expect(saved).toMatchObject({ status: 'broken', label: '' });
    await store.deleteFast(saved);
    expect(store.fast('2026-12-21')).toBeUndefined();
    await store.restoreFast(saved);
    expect(store.fast('2026-12-21')?.status).toBe('broken');
  });

  it('moves events with a corrected month start, and back', async () => {
    const titles = (d: string) => store.eventsOn(d).map((e) => e.title);
    expect(titles('2027-02-08')).toContain('Awal Ramadan');
    await store.setHijriStart('1448-09', '2027-02-09');
    await reopen();
    expect(titles('2027-02-08')).toEqual([]);
    expect(titles('2027-02-09')).toContain('Awal Ramadan');
    await store.setHijriStart('1448-09', null);
    expect(titles('2027-02-08')).toContain('Awal Ramadan');
  });

  it('shows own events beside the presets', async () => {
    const event = await store.saveEvent({ title: ' Kenduri ', date: '2027-02-08', repeats: 'none', note: '' });
    expect(store.eventsOn('2027-02-08').map((e) => e.title)).toEqual(['Awal Ramadan', 'Kenduri']);
    await store.deleteEvent(event);
    expect(store.eventsOn('2027-02-08')).toHaveLength(1);
  });
});

describe('meals', () => {
  const eat = (text: string, time: string | null = '12:00', date = store.today) => store.saveMeal({ date, time, text });

  it('lists a day by time, with unknown times last', async () => {
    await eat('Tea', null);
    await eat(' Nasi lemak ', '08:10');
    const snack = await eat('Biskut', '10:30');
    await reopen();
    expect(store.mealsOn('2026-12-21').map((m) => m.text)).toEqual(['Nasi lemak', 'Biskut', 'Tea']);
    expect(store.mealsOn('2026-12-20')).toEqual([]);

    await store.saveMeal({ date: snack.date, time: '07:00', text: 'Biskut kering' }, snack);
    expect(store.mealsOn('2026-12-21').map((m) => m.text)).toEqual(['Biskut kering', 'Nasi lemak', 'Tea']);
    await store.deleteMeal(snack);
    expect(store.mealsOn('2026-12-21')).toHaveLength(2);
    await store.restoreMeal(snack);
    expect(store.mealsOn('2026-12-21')).toHaveLength(3);
    expect(store.exportData().data.meals).toHaveLength(3);
  });

  it('suggests what is eaten often, not once or long ago', async () => {
    for (const date of ['2026-12-19', '2026-12-20', '2026-12-21']) await eat('biskut', null, date);
    go('2026-12-21T11:00:00');
    await eat('Biskut');
    await eat('Roti canai', null, '2026-12-20');
    await eat('Roti canai');
    await eat('Steak');
    await eat('Laksa', null, '2026-10-01');
    await eat('Laksa', null, '2026-10-02');
    expect(store.frequentMeals.map((m) => m.text)).toEqual(['Biskut', 'Roti canai']);
  });

  it('remembers the last estimate for a repeated meal, even if one in between had none', async () => {
    await store.saveMeal({ date: store.today, time: null, text: 'Biskut', calories: 100 });
    go('2026-12-21T11:00:00');
    await store.saveMeal({ date: store.today, time: null, text: 'biskut', calories: 120 });
    go('2026-12-21T12:00:00');
    await eat('Biskut');
    expect(store.frequentMeals).toEqual([{ text: 'Biskut', calories: 120 }]);
  });

  it('adds up estimates, and tells none from zero', async () => {
    const { totalCalories } = await import('../src/lib/meals');
    await eat('Tea');
    expect(totalCalories(store.mealsOn(store.today))).toBeNull();
    await store.saveMeal({ date: store.today, time: null, text: 'Water', calories: 0 });
    expect(totalCalories(store.mealsOn(store.today))).toBe(0);
    await store.saveMeal({ date: store.today, time: null, text: 'Nasi', calories: 650 });
    expect(totalCalories(store.mealsOn(store.today))).toBe(650);
  });

  it('keeps one calorie target, and can clear and set it again', async () => {
    expect(store.calorieTarget).toBeNull();
    await store.setCalorieTarget(1800);
    await reopen();
    expect(store.calorieTarget).toBe(1800);
    await store.setCalorieTarget(null);
    expect(store.calorieTarget).toBeNull();
    await store.setCalorieTarget(2000);
    expect(store.exportData().data.preferences).toMatchObject([{ id: 'preferences', calorieTarget: 2000 }]);
  });

  it('does not count towards the day', async () => {
    await add();
    const before = store.completionOn(store.today);
    await eat('Biskut');
    expect(store.completionOn(store.today)).toEqual(before);
  });
});

describe('wishlist', () => {
  const plain = ({ item }: { item: import('../src/lib/types').WishItem }) => {
    const { id, createdAt, updatedAt, deletedAt, ...rest } = item;
    return rest;
  };

  it('carries unfinished items forward without copying them', async () => {
    const shoes = await store.addWish(' Running shoes ', 2026);
    const camera = await store.addWish('Camera', 2026);
    await store.saveWish(camera, { ...plain(store.wish(camera.id)!), status: 'purchased', actualCost: 900 }, [2026]);
    const moved = await store.carryForward(store.wishes, 2027);
    await reopen();
    expect(moved.map((v) => v.item.title)).toEqual(['Running shoes']);
    expect(store.wishes).toHaveLength(2);
    expect(store.wish(shoes.id)?.years).toEqual([2026, 2027]);
    expect(await store.carryForward(store.wishes, 2027)).toEqual([]);
    await store.undoCarry(moved);
    expect(store.wish(shoes.id)?.years).toEqual([2026]);
  });

  it('dates a purchase, lists it in that year, and clears the date if undone', async () => {
    const tv = await store.addWish('Television', null);
    await store.saveWish(tv, { ...plain(store.wish(tv.id)!), status: 'purchased' }, []);
    expect(store.wish(tv.id)).toMatchObject({ item: { purchasedOn: '2026-12-21' }, years: [2026] });
    await store.saveWish(store.wish(tv.id)!.item, { ...plain(store.wish(tv.id)!), status: 'planned' }, [2026]);
    expect(store.wish(tv.id)?.item.purchasedOn).toBeNull();
  });

  it('restores a deleted item with its years', async () => {
    const item = await store.addWish('Travel', 2027);
    const view = store.wish(item.id)!;
    await store.deleteWish(view);
    expect(store.wishes).toEqual([]);
    await store.restoreWish(view);
    await reopen();
    expect(store.wish(item.id)?.years).toEqual([2027]);
  });
});

it('keeps a reminder when an edit does not mention it, without a new schedule', async () => {
  const id = await add({ rule: { ...defaultRule(), time: '06:00' }, remindBefore: 10 });
  const before = store.scheduleOf(id)?.id;
  const { categoryId, measures } = store.activity(id)!;
  const input = { name: 'Fajr', categoryId, measures, rule: { ...defaultRule(), time: '06:00' } };
  await store.updateActivity(id, input);
  expect(store.activity(id)?.remindBefore).toBe(10);
  await store.updateActivity(id, { ...input, remindBefore: null });
  expect(store.activity(id)?.remindBefore).toBeNull();
  expect(store.scheduleOf(id)?.id).toBe(before);
});

it('upgrades a database from the first release without losing data', async () => {
  globalThis.indexedDB = new IDBFactory();
  const tables = ['categories', 'activities', 'schedules', 'records', 'statuses', 'tags', 'reflections'];
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('basic365', 1);
    request.onupgradeneeded = () => {
      for (const t of tables) request.result.createObjectStore(t, { keyPath: 'id' });
      request.transaction!.objectStore('reflections').put({
        id: '2026-12-20', date: '2026-12-20', text: 'Before', createdAt: '', updatedAt: '', deletedAt: null,
      });
    };
    request.onsuccess = () => (request.result.close(), resolve());
    request.onerror = () => reject(request.error);
  });
  vi.resetModules();
  ({ Store } = await import('../src/lib/store.svelte'));
  await reopen();
  expect(store.reflection('2026-12-20')).toBe('Before');
  expect(store.goals).toEqual([]);
  expect(store.fasts).toEqual([]);
  expect(store.wishes).toEqual([]);
});

describe('when another window holds the data', () => {
  /** Keeps every table locked until released, like a suspended page. */
  async function hold() {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('basic365');
      request.onsuccess = () => resolve(request.result);
    });
    const tx = db.transaction([...db.objectStoreNames], 'readwrite');
    let held = true;
    const spin = () => {
      if (held) tx.objectStore('meta').get('x').onsuccess = spin;
    };
    spin();
    return () => ((held = false), new Promise((done) => (tx.oncomplete = done)).then(() => db.close()));
  }

  it('gives up on saving, says so, and saves nothing later', async () => {
    const { patience, StorageBusy } = await import('../src/lib/db');
    patience.ms = 60;
    const release = await hold();
    await expect(store.saveReflection('2026-12-21', 'Lost')).rejects.toBeInstanceOf(StorageBusy);
    await release();
    await reopen();
    expect(store.reflection('2026-12-21')).toBe('');
    await store.saveReflection('2026-12-21', 'Kept');
    expect(store.reflection('2026-12-21')).toBe('Kept');
  });

  it('opens by itself once the data is free', async () => {
    const release = await hold();
    const opening = new Store();
    const loaded = opening.load();
    expect(opening.ready).toBe(false);
    await release();
    await loaded;
    expect(opening.ready).toBe(true);
  });

  it('stops syncing while hidden, but still saves', async () => {
    const db = await import('../src/lib/db');
    db.pauseSync(true);
    await expect(db.outgoing(new Set())).rejects.toThrow();
    await expect(db.receive([], 5)).rejects.toThrow();
    await store.saveReflection('2026-12-21', 'Kept');
    db.pauseSync(false);
    expect(await db.outgoing(new Set())).toEqual([]);
    const interrupted = db.receive([], 5);
    await Promise.resolve();
    await Promise.resolve();
    db.pauseSync(true);
    await interrupted.catch(() => {});
    db.pauseSync(false);
    await db.receive([], 9);
    expect((await db.readMeta()).cursor).toBe(9);
  });
});

it('keeps synced data when meals arrive in an update, and fetches everything again', async () => {
  globalThis.indexedDB = new IDBFactory();
  const at = '2026-12-20T01:00:00.000Z';
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('basic365', 5);
    request.onupgradeneeded = () => {
      const tables = ['categories', 'activities', 'schedules', 'records', 'statuses', 'tags', 'reflections', 'goals'];
      tables.push('goalActivities', 'goalSteps', 'events', 'hijriStarts', 'fasts', 'wishes', 'wishYears');
      for (const t of tables) request.result.createObjectStore(t, { keyPath: 'id' });
      for (const t of ['outbox', 'revs', 'conflicts', 'meta']) request.result.createObjectStore(t, { keyPath: 'key' });
      const row = { id: 'r', createdAt: at, updatedAt: at, deletedAt: null, date: '2026-12-20', text: 'Before' };
      request.transaction!.objectStore('reflections').put(row);
      request.transaction!.objectStore('meta').put({ key: 'cursor', value: 40 });
      request.transaction!.objectStore('meta').put({ key: 'account', value: { id: 'u', email: 'a@b.co', hasPassword: true } });
    };
    request.onsuccess = () => (request.result.close(), resolve());
    request.onerror = () => reject(request.error);
  });
  vi.resetModules();
  ({ Store } = await import('../src/lib/store.svelte'));
  await reopen();
  const { readMeta } = await import('../src/lib/db');
  expect(store.reflection('2026-12-20')).toBe('Before');
  expect(await readMeta()).toMatchObject({ cursor: 0, account: { id: 'u' } });
  await store.saveMeal({ date: '2026-12-21', time: null, text: 'Biskut' });
  expect((await readMeta()).waiting).toBeGreaterThan(0);
});

it('keeps what another tab changed in an activity, goal or record while its form was open', async () => {
  const id = await add();
  const other = await add({ name: 'Zohor' });
  const activity = store.activity(id)!;
  const rule = store.scheduleOf(id)!;
  await store.updateActivity(id, { ...activity, rule: { ...defaultRule(), kind: 'weekdays', days: [1] } });
  await store.updateActivity(id, { ...activity, name: 'Fajr', rule }, { activity, rule });
  expect(store.activity(id)!.name).toBe('Fajr');
  expect(store.scheduleOf(id)).toMatchObject({ kind: 'weekdays', days: [1] });

  const input = { title: 'Pray', kind: 'total' as const, measure: null, unit: '', target: 5, baseline: null, startsOn: store.today, endsOn: null };
  const goalId = await store.saveGoal(input, [id]);
  const { goal } = store.goal(goalId)!;
  await store.saveGoal({ ...input, target: 9 }, [id, other], goal);
  await store.saveGoal({ ...input, title: 'Pray more' }, [id], goal, [id]);
  expect(store.goal(goalId)).toMatchObject({ goal: { title: 'Pray more', target: 9 }, activities: [{ id }, { id: other }] });

  const made = await record(id);
  await store.saveRecord({ activityId: id, date: made.date, time: '09:00', values: [], tagIds: [], note: 'One' }, made);
  await store.saveRecord({ activityId: id, date: made.date, time: '10:00', values: [], tagIds: [], note: '' }, made);
  expect(store.recordsOf(id)[0]).toMatchObject({ note: 'One', at: new Date(`${made.date}T10:00:00`).toISOString() });
});

it('keeps the exact moment of a record when only its note is edited', async () => {
  const id = await add();
  const made = await record(id);
  await store.useVersion('records', { ...made, at: made.at.replace('00.000Z', '42.000Z'), timezone: 'Asia/Kuala_Lumpur' } as never);
  const before = store.recordsOf(id)[0];
  await store.saveRecord({ activityId: id, date: before.date, time: '09:00', values: [], tagIds: [], note: 'Calm' }, before);
  expect(store.recordsOf(id)[0]).toMatchObject({ note: 'Calm', at: before.at, timezone: 'Asia/Kuala_Lumpur' });
});

it('says when a newer version has taken over the database', async () => {
  const { Outdated, whenOutdated } = await import('../src/lib/db');
  let told = 0;
  whenOutdated(() => told++);
  await new Promise<void>((resolve) => {
    const request = indexedDB.open('basic365', 99);
    request.onsuccess = () => (request.result.close(), resolve());
  });
  expect(told).toBe(1);
  await expect(store.saveReflection('2026-12-21', 'Lost')).rejects.toBeInstanceOf(Outdated);
  await expect(new Store().load()).rejects.toBeInstanceOf(Outdated);
});

it('reports a save that is too far along to stop by its real outcome', async () => {
  const { patience } = await import('../src/lib/db');
  patience.ms = 40;
  const { transaction } = IDBDatabase.prototype;
  IDBDatabase.prototype.transaction = function (...args) {
    const tx = transaction.apply(this, args);
    tx.abort = () => {
      throw new DOMException('Already committing', 'InvalidStateError');
    };
    // The confirmation arrives after patience has run out.
    Object.defineProperty(tx, 'oncomplete', {
      set: (done: () => void) => tx.addEventListener('complete', () => setTimeout(done, 120)),
    });
    return tx;
  };
  try {
    const meal = await store.saveMeal({ date: '2026-12-21', time: null, text: 'Biskut' });
    expect(store.mealsOn('2026-12-21')).toEqual([meal]);
  } finally {
    IDBDatabase.prototype.transaction = transaction;
  }
});

it('offers "Sampai awal" and "Sampai lewat" for Jumaat only, and keeps what was already chosen', async () => {
  const religion = store.categories.find((c) => c.name === 'Religion')!.id;
  const zohor = store.activity(await add({ name: 'Zohor', categoryId: religion }))!;
  const asar = store.activity(await add({ name: 'Asar', categoryId: religion }))!;
  const labels = (...args: Parameters<typeof store.tagsFor>) => store.tagsFor(...args).map((t) => t.label);
  expect(labels(zohor, '2027-01-01').slice(0, 2)).toEqual(['Sampai awal', 'Sampai lewat']);
  expect(labels(zohor, '2027-01-01').join()).not.toContain('Solat');
  for (const list of [labels(zohor, '2027-01-02'), labels(asar, '2027-01-01')]) {
    expect(list.join()).not.toContain('Sampai');
    expect(list).toContain('Solat berjemaah');
    expect(list).toContain('Solat lewat');
  }
  const old = store.tags.find((t) => t.label === 'Solat berjemaah')!.id;
  expect(labels(zohor, '2027-01-01', [old])).toContain('Solat berjemaah');
});

it('asks how much only for Recite Kahfi, which falls on Fridays', async () => {
  const { TEMPLATES } = await import('../src/lib/templates');
  const [id] = await store.addTemplates(TEMPLATES.filter((t) => t.name === 'Recite Kahfi'));
  go('2027-01-01T10:00:00');
  expect(store.occurrencesOn('2027-01-01').map((o) => o.activity.id)).toEqual([id]);
  expect(store.occurrencesOn('2027-01-02')).toEqual([]);
  const labels = (name: string) =>
    store.tagsFor({ ...store.activity(id)!, name }, '2027-01-01').map((t) => t.label).join();
  expect(labels('Recite Kahfi')).toContain('First 10,Last 10,Full,Partially');
  expect(labels('Recite Kahfi')).not.toMatch(/Solat|Sampai/);
  expect(labels('Zohor') + labels('Asar')).not.toMatch(/First 10|Partially/);
});

it('stops an archived activity even when another device changed its schedule meanwhile', async () => {
  const id = await add();
  const rule = store.scheduleOf(id)!;
  go('2026-12-22T10:00:00');
  await store.setArchived(id, true);
  const stray = { ...rule, id: 'stray', startsOn: '2026-12-22', endsOn: null, createdAt: '2026-12-22T01:00:00.000Z' };
  await store.useVersion('schedules', stray as never);
  expect(store.occurrencesOn('2026-12-23')).toEqual([]);
  expect(store.occurrencesOn('2026-12-21')).toHaveLength(1);
  await store.setArchived(id, false);
  expect(store.occurrencesOn('2026-12-23')).toHaveLength(1);
});

it('stores a usable target when the box was emptied before choosing another schedule', async () => {
  const id = await add({ rule: { ...defaultRule(), target: null } });
  expect(store.scheduleOf(id)!.target).toBe(3);
});

it('brings back "skipped" when a tick is undone', async () => {
  const id = await add();
  const day = '2026-12-21';
  await store.setStatus([{ activityId: id, date: day }], 'skipped');
  const decision = store.decisionOn(id, day);
  const made = await record(id);
  expect(store.occurrencesOn(day)[0].status).toBe('completed');
  await store.undoRecord(made, decision);
  expect(store.occurrencesOn(day)[0].status).toBe('skipped');
});

it('keeps Zohor on Fridays for those who pray it, always or once', async () => {
  const { nameOn } = await import('../src/lib/names');
  const { ZOHOR_TAG } = await import('../src/lib/templates');
  const friday = '2027-01-01';
  const religion = store.categories.find((c) => c.name === 'Religion')!.id;
  const id = await add({ name: 'Zohor', categoryId: religion });
  const labels = (chosen: string[] = []) => store.tagsFor(store.activity(id)!, friday, chosen).map((t) => t.label).join();
  expect(nameOn(store.activity(id)!, friday)).toBe('Jumaat');
  expect(labels()).not.toContain('Prayed Zohor');
  // Once, as a traveller.
  expect(nameOn(store.activity(id)!, friday, [ZOHOR_TAG])).toBe('Zohor');
  expect(labels([ZOHOR_TAG])).toContain('Solat berjemaah');
  expect(labels([ZOHOR_TAG])).not.toMatch(/Sampai|Prayed/);
  // Always.
  const activity = store.activity(id)!;
  const input = { name: 'Zohor', categoryId: religion, measures: [], rule: defaultRule() };
  await store.updateActivity(id, { ...input, jumaat: false }, { activity });
  expect(nameOn(store.activity(id)!, friday)).toBe('Zohor');
  expect(labels()).toContain('Solat berjemaah');
  await store.updateActivity(id, input);
  expect(store.activity(id)!.jumaat).toBe(false);
});

describe('solat reminders', () => {
  const times = () => store.solat.map((s) => [s.activity.name, s.schedule.time, s.activity.remindBefore ?? null]);

  it('turns on all five at their times from today, and off again', async () => {
    for (const name of ['Isyak', 'Subuh', 'Zohor', 'Asar', 'Maghrib', 'Reading']) await add({ name });
    await add({ name: 'Zuhur', rule: { ...defaultRule(), kind: 'none' } });
    go('2026-12-22T10:00:00');
    await store.setSolatReminders(true);
    await reopen();
    expect(times()).toEqual([
      ['Subuh', '06:30', 0], ['Zohor', '14:00', 0], ['Asar', '17:00', 0], ['Maghrib', '20:00', 0], ['Isyak', '21:00', 0],
    ]);
    expect(store.activities.find((a) => a.name === 'Reading')!.remindBefore).toBeNull();
    // Yesterday keeps the schedule it had.
    const subuh = store.solat[0].activity.id;
    expect(store.scheduleOf(subuh, '2026-12-21')!.time).toBeNull();
    expect(store.occurrencesOn('2026-12-22').filter((o) => o.activity.id === subuh)).toHaveLength(1);
    await store.setSolatReminders(false);
    expect(times().map(([, time, before]) => [time, before])).toEqual(Array(5).fill([null, null]));
  });

  it('keeps a time and days the user chose', async () => {
    const id = await add({ name: 'Subuh', rule: { ...defaultRule(), kind: 'weekdays', days: [1, 2], time: '05:50' } });
    await add({ name: 'Asar', rule: { ...defaultRule(), kind: 'weekdays', days: [1, 2] } });
    await store.setSolatReminders(true);
    expect(times()).toEqual([['Subuh', '05:50', 0], ['Asar', '17:00', 0]]);
    expect(store.solat[1].schedule.days).toEqual([1, 2]);
    await store.setSolatReminders(false);
    expect(store.scheduleOf(id)!.time).toBe('05:50');
  });
});
