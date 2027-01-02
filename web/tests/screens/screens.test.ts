import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import type { Component } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Store } from '../../src/lib/store.svelte';

// Screens as the user meets them, on a simulated page.

let store: Store;
// Loaded afresh with the app, as both must share one copy.
let svelte: typeof import('svelte');
let mounted: Record<string, unknown>[] = [];
let errors: unknown[] = [];

const settle = async (ms = 30) => {
  await new Promise((done) => setTimeout(done, ms));
  svelte.flushSync();
};
const show = async (path: string, props: Record<string, unknown> = {}) => {
  const { default: Screen } = (await screens[path]()) as { default: Component<any> };
  mounted.push(svelte.mount(Screen, { target: document.body, props }));
  await settle();
};
const screens = import.meta.glob(['../../src/App.svelte', '../../src/screens/*.svelte', '../../src/components/*.svelte']);
const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const type = (field: HTMLInputElement | HTMLTextAreaElement, text: string) => {
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  svelte.flushSync();
};
const button = (text: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)!;

/** Keeps the data locked until released, like a suspended window. */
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

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  document.body.innerHTML = '';
  location.hash = '';
  errors = [];
  vi.resetModules();
  vi.spyOn(console, 'error').mockImplementation((...e) => void errors.push(e));
  vi.stubGlobal('scrollTo', () => {});
  svelte = await import('svelte');
  ({ store } = await import('../../src/lib/store.svelte'));
  await store.load();
});
afterEach(async () => {
  for (const screen of mounted) await svelte.unmount(screen);
  mounted = [];
  vi.restoreAllMocks();
});

it('shows a reflection that arrives while the box is open, and builds on it', async () => {
  await show('../../src/components/DailyReflection.svelte', { date: store.today });
  const box = find<HTMLTextAreaElement>('textarea');
  await store.saveReflection(store.today, 'From laptop');
  await settle();
  expect(box.value).toBe('From laptop');
  type(box, 'From laptop. And phone ');
  box.dispatchEvent(new Event('blur'));
  await settle();
  expect(store.reflection(store.today)).toBe('From laptop. And phone');
  // The space just typed stays, ready for the next word.
  expect(box.value).toBe('From laptop. And phone ');
});

it('leaves half-typed text alone when something arrives', async () => {
  await show('../../src/components/DailyReflection.svelte', { date: store.today });
  const box = find<HTMLTextAreaElement>('textarea');
  type(box, 'Typing');
  await store.saveReflection(store.today, 'From laptop');
  await settle();
  expect(box.value).toBe('Typing');
});

it('opens the calendar with two events of the same name on one day', async () => {
  const event = { title: 'Birthday', date: store.today, repeats: 'yearly' as const, note: '' };
  await store.saveEvent(event);
  await store.saveEvent(event);
  await show('../../src/screens/Calendar.svelte');
  const coming = [...document.querySelectorAll('section')].find((s) => s.querySelector('h2')?.textContent === 'Coming up')!;
  expect(coming.textContent!.match(/Birthday/g)!.length).toBeGreaterThanOrEqual(2);
});

it('adds one meal however often Add is tapped while storage is busy', async () => {
  await show('../../src/components/Meals.svelte', { date: store.today });
  const release = await hold();
  type(find('input'), 'Biskut');
  for (let i = 0; i < 3; i++) button('Add').click();
  await settle();
  await release();
  await settle(60);
  expect(store.mealsOn(store.today).map((m) => m.text)).toEqual(['Biskut']);
  type(find('input'), 'Teh');
  button('Add').click();
  await settle();
  expect(store.mealsOn(store.today)).toHaveLength(2);
});

it('says inside the record sheet when saving failed, and keeps what was typed', async () => {
  const { patience } = await import('../../src/lib/db');
  const { defaultRule } = await import('../../src/lib/schedule');
  patience.ms = 1300;
  const [id] = await store.addActivities([{ name: 'Subuh', categoryId: store.categories[0].id, measures: [], rule: defaultRule() }]);
  await show('../../src/components/RecordSheet.svelte', { activity: store.activity(id), date: store.today });
  const release = await hold();
  type(find('dialog textarea'), 'Calm');
  button('Save record').click();
  await settle(1100);
  expect(find('dialog').textContent).toContain('Still saving');
  await settle(400);
  expect(find('dialog').textContent).toContain('That wasn’t saved');
  expect(find<HTMLDialogElement>('dialog').open).toBe(true);
  expect(find<HTMLTextAreaElement>('dialog textarea').value).toBe('Calm');
  await release();
  button('Save record').click();
  await settle(60);
  expect(store.recordsOf(id)).toHaveLength(1);
});

it('asks an old window to reload after an update', async () => {
  const { defaultRule } = await import('../../src/lib/schedule');
  await store.addActivities([{ name: 'Subuh', categoryId: store.categories[0].id, measures: [], rule: defaultRule() }]);
  await show('../../src/App.svelte');
  expect(document.body.textContent).not.toContain('was updated');
  await new Promise<void>((resolve) => {
    const request = indexedDB.open('basic365', 99);
    request.onsuccess = () => (request.result.close(), resolve());
  });
  await settle();
  expect(document.body.textContent).toContain('Basic 365 was updated in another window');
  expect(button('Reload')).toBeTruthy();
});

it('shows Zohor as Jumaat on a Friday, without renaming the activity', async () => {
  const { defaultRule } = await import('../../src/lib/schedule');
  const [id] = await store.addActivities([{ name: 'Zohor', categoryId: store.categories[0].id, measures: [], rule: defaultRule() }]);
  for (const [date, name] of [['2027-01-01', 'Jumaat'], ['2027-01-02', 'Zohor']]) {
    document.body.innerHTML = '';
    await show('../../src/components/ActivityRow.svelte', { activity: store.activity(id), date, records: [], status: 'pending' });
    expect(document.body.textContent).toContain(name);
  }
  expect(store.activity(id)!.name).toBe('Zohor');
});

it('records one amount for Recite Kahfi, and asks when none is chosen', async () => {
  const { TEMPLATES } = await import('../../src/lib/templates');
  const { quickRecord, ui } = await import('../../src/lib/ui.svelte');
  const [id] = await store.addTemplates(TEMPLATES.filter((t) => t.name === 'Recite Kahfi'));
  await quickRecord(store.activity(id)!, store.today);
  expect(ui.sheet?.activity.id).toBe(id);
  expect(store.recordsOf(id)).toEqual([]);
  await show('../../src/components/RecordSheet.svelte', { activity: store.activity(id), date: store.today });
  button('Save record').click();
  await settle();
  expect(find('dialog').textContent).toContain('Choose how much you recited.');
  const choose = (label: string) =>
    [...document.querySelectorAll('label')].find((l) => l.textContent!.trim() === label)!.querySelector('input')!.click();
  choose('Full');
  choose('First 10');
  button('Save record').click();
  await settle(60);
  expect(store.recordsOf(id)[0].tagIds.map((t) => store.tag(t)!.label)).toEqual(['First 10']);
});

it('adds a ready-made activity from the New activity page', async () => {
  await show('../../src/screens/ActivityForm.svelte');
  button('Recite Kahfi').click();
  await settle(60);
  expect(store.activities.map((a) => a.name)).toEqual(['Recite Kahfi']);
  expect(store.scheduleOf(store.activities[0].id)).toMatchObject({ kind: 'weekdays', days: [5] });
});

it('records Zohor on a Friday for a traveller', async () => {
  const { defaultRule } = await import('../../src/lib/schedule');
  const [id] = await store.addActivities([{ name: 'Zohor', categoryId: store.categories[0].id, measures: [], rule: defaultRule() }]);
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-01T14:00:00') });
  store.now = new Date();
  const props = { activity: store.activity(id), date: '2027-01-01' };
  await show('../../src/components/RecordSheet.svelte', props);
  expect(find('dialog h2').textContent).toBe('Jumaat');
  find<HTMLInputElement>('input[value=Zohor]').click();
  await settle();
  expect(find('dialog h2').textContent).toBe('Zohor');
  button('Save record').click();
  await settle(60);
  const records = store.recordsOf(id);
  document.body.innerHTML = '';
  await show('../../src/components/ActivityRow.svelte', { ...props, records, status: 'completed' });
  expect(document.body.textContent).not.toContain('Jumaat');
  vi.useRealTimers();
});

it('asks about Fridays when Zohor is picked at the start', async () => {
  await show('../../src/screens/Welcome.svelte');
  expect(document.body.textContent).not.toContain('On Fridays');
  find<HTMLInputElement>('input[value=Zohor]').click();
  await settle();
  const choice = [...document.querySelectorAll('fieldset fieldset label')].find((l) => l.textContent!.trim() === 'Zohor')!;
  choice.querySelector('input')!.click();
  await settle();
  button('Add 1 and start').click();
  await settle(60);
  expect(store.activities).toMatchObject([{ name: 'Zohor', jumaat: false }]);
});

it('adds calories to a meal, and shows the day against the target', async () => {
  await store.setCalorieTarget(1800);
  await show('../../src/components/Meals.svelte', { date: store.today });
  const section = find('section');
  expect(section.textContent).toMatch(/0\s+of 1,800 kcal/);
  type(find('input'), 'Nasi');
  type(find('input[type=number]'), '650');
  button('Add').click();
  await settle();
  expect(store.mealsOn(store.today)).toMatchObject([{ text: 'Nasi', calories: 650 }]);
  expect(section.textContent).toMatch(/650\s+of 1,800 kcal/);
  expect(find<HTMLInputElement>('input[type=number]').value).toBe('');
  // Left empty, it is simply unknown.
  type(find('input'), 'Teh');
  button('Add').click();
  await settle();
  expect(store.mealsOn(store.today).find((m) => m.text === 'Teh')!.calories).toBeNull();
});

it('sets a calorie target and solat reminders in settings, and refuses a bad target', async () => {
  await store.addActivities([{ name: 'Subuh', categoryId: store.categories[0].id, measures: [], rule: { kind: 'daily', days: [], target: 3, time: null, windowMinutes: 60 } }]);
  await show('../../src/screens/Settings.svelte');
  const field = find<HTMLInputElement>('input[type=number]');
  const enter = async (value: string) => {
    field.value = value;
    field.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
  };
  await enter('1800');
  expect(store.calorieTarget).toBe(1800);
  await enter('-5');
  expect(store.calorieTarget).toBe(1800);
  expect(document.body.textContent).toContain('Enter a whole number');
  button('Turn on solat reminders').click();
  await settle();
  expect(store.solat).toMatchObject([{ reminds: true, schedule: { time: '06:30' } }]);
  button('Turn off solat reminders').click();
  await settle();
  expect(store.solat[0].reminds).toBe(false);
});
