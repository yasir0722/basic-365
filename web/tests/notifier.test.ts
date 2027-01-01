import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';

const saved = new Map<string, string>();
const showNotification = vi.fn(async () => {});
const page = { visibilityState: 'hidden' };

vi.stubGlobal('localStorage', {
  getItem: (k: string) => saved.get(k) ?? null,
  setItem: (k: string, v: string) => void saved.set(k, v),
  removeItem: (k: string) => void saved.delete(k),
});
vi.stubGlobal('document', page);
vi.stubGlobal('Notification', { permission: 'default', requestPermission: async () => 'granted' });
vi.stubGlobal('navigator', {
  serviceWorker: { getRegistration: async () => ({ active: {}, showNotification }) },
});

const { notifier } = await import('../src/lib/notifier.svelte');
const { store } = await import('../src/lib/store.svelte');

const reminder = { title: 'Jog', body: 'Scheduled for 08:00' };

beforeEach(() => {
  saved.clear();
  showNotification.mockClear();
  notifier.prompts = [];
  notifier.turnOff();
  page.visibilityState = 'hidden';
  vi.useFakeTimers({ now: new Date('2026-12-22T08:00:00'), toFake: ['Date'] });
  vi.spyOn(store, 'today', 'get').mockReturnValue('2026-12-22');
  vi.spyOn(store, 'occurrencesOn').mockImplementation((date) =>
    date === '2026-12-22'
      ? ([{ activity: { id: 'a', name: 'Jog', remindBefore: 0 }, schedule: { time: '08:00' }, date, status: 'pending' }] as never)
      : [],
  );
});

it('notifies once from the background', async () => {
  await notifier.turnOn();
  await notifier.check();
  await notifier.check();
  expect(showNotification).toHaveBeenCalledTimes(1);
  expect(showNotification).toHaveBeenCalledWith('Jog', expect.objectContaining({ body: reminder.body, data: { path: '/' } }));
});

it('keeps a reminder for later when hidden without notifications', async () => {
  await notifier.check();
  expect(notifier.prompts).toEqual([]);
  page.visibilityState = 'visible';
  await notifier.check();
  expect(notifier.prompts).toMatchObject([reminder]);
  expect(showNotification).not.toHaveBeenCalled();
});

it('shows only the prompt while the app is in view', async () => {
  await notifier.turnOn();
  page.visibilityState = 'visible';
  await notifier.check();
  expect(notifier.prompts).toHaveLength(1);
  expect(showNotification).not.toHaveBeenCalled();
});

it('brings back a reminder snoozed past midnight, and only that', async () => {
  page.visibilityState = 'visible';
  let today = '2026-12-22';
  vi.spyOn(store, 'today', 'get').mockImplementation(() => today);
  vi.spyOn(store, 'occurrencesOn').mockImplementation((date) =>
    date === '2026-12-22'
      ? (['a', 'b'].map((id) => ({ activity: { id, name: id, remindBefore: 0 }, schedule: { time: '23:55' }, date, status: 'pending' })) as never)
      : [],
  );
  notifier.setCheckIn('23:55');
  vi.setSystemTime(new Date('2026-12-22T23:55:00'));
  await notifier.check();
  const [a, b, evening] = notifier.prompts;
  notifier.snooze(a);
  notifier.snooze(evening);
  notifier.dismiss(b);
  today = '2026-12-23';
  vi.setSystemTime(new Date('2026-12-23T00:05:00'));
  await notifier.check();
  expect(notifier.open.map((p) => p.key)).toEqual([a.key, evening.key]);
  notifier.setCheckIn('');
});
