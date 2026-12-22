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
});
