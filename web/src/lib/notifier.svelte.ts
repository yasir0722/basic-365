import { addDays } from './dates';
import {
  activityReminders,
  checkIn,
  dueNow,
  isUnsettled,
  prune,
  SNOOZE,
  type Reminder,
  type ReminderState,
} from './reminders';
import { store } from './store.svelte';

// These belong to the device, not the account: a phone and a laptop may differ.
const STATE = 'reminders';
const NOTIFY = 'notifications';
const CHECK_IN = 'check-in';

function readState(): ReminderState {
  try {
    const saved = JSON.parse(localStorage.getItem(STATE) ?? '{}');
    return { shown: saved.shown ?? {}, snoozed: saved.snoozed ?? {} };
  } catch {
    return { shown: {}, snoozed: {} };
  }
}
const writeState = (state: ReminderState) =>
  localStorage.setItem(STATE, JSON.stringify(prune(state, Date.now())));

async function notify(title: string, body: string, tag: string, path: string) {
  // Phones only allow notifications that come from the service worker.
  const worker = await navigator.serviceWorker?.getRegistration();
  const options = { body, tag, icon: '/icon-192.png', data: { path } };
  if (worker?.active) await worker.showNotification(title, options);
  else {
    const notification = new Notification(title, options);
    notification.onclick = () => {
      focus();
      location.hash = path;
      notification.close();
    };
  }
}

class Notifier {
  readonly supported = 'Notification' in globalThis;
  permission = $state(this.supported ? Notification.permission : 'denied');
  wanted = $state(localStorage.getItem(NOTIFY) === 'on');
  checkInTime = $state(localStorage.getItem(CHECK_IN) ?? '');
  prompts = $state.raw<Reminder[]>([]);

  enabled = $derived(this.wanted && this.permission === 'granted');

  /** Prompts that still matter: settling the activity elsewhere clears its own. */
  open = $derived(
    this.prompts.filter((p) =>
      p.activityId
        ? store.occurrencesOn(p.date).some((o) => o.activity.id === p.activityId && isUnsettled(o.status))
        : p.late || p.date === store.today,
    ),
  );

  /** Must be called from a tap: browsers ignore permission requests otherwise. */
  async turnOn() {
    if (!this.supported) return;
    this.permission = await Notification.requestPermission();
    if (this.permission !== 'granted') return;
    this.wanted = true;
    localStorage.setItem(NOTIFY, 'on');
  }
  turnOff() {
    this.wanted = false;
    localStorage.removeItem(NOTIFY);
  }
  test = () => notify('Reminders are on', 'This is how a reminder will look.', 'test', '/');

  setCheckIn(time: string) {
    this.checkInTime = time;
    if (time) localStorage.setItem(CHECK_IN, time);
    else localStorage.removeItem(CHECK_IN);
  }

  /** Shows whatever has come due. Safe to call often and from several tabs. */
  async check() {
    // A hidden page that can't notify leaves the reminder for one that can be seen.
    if (document.visibilityState === 'hidden' && !this.enabled) return;
    const today = store.today;
    const due = store.occurrencesOn(today);
    const yesterday = addDays(today, -1);
    const before = store.occurrencesOn(yesterday);
    const { snoozed } = readState();
    const reminders = [
      // Snoozed shortly before midnight.
      ...[...activityReminders(before), ...checkIn(this.checkInTime || null, yesterday, before)]
        .filter((r) => r.key in snoozed)
        .map((r) => ({ ...r, late: true })),
      ...activityReminders([...due, ...store.occurrencesOn(addDays(today, 1))]),
      ...checkIn(this.checkInTime || null, today, due),
    ];
    if (reminders.length === 0) return;

    const claim = () => {
      const now = Date.now();
      const state = readState();
      const ready = dueNow(reminders, state, now);
      if (ready.length) {
        for (const { key } of ready) {
          state.shown[key] = now;
          delete state.snoozed[key];
        }
        writeState(state);
      }
      return ready;
    };
    // With several tabs open, only one may announce each reminder.
    const ready = navigator.locks ? await navigator.locks.request('basic365-reminders', claim) : claim();
    if (ready.length === 0) return;

    this.prompts = [...this.prompts.filter((p) => !ready.some((r) => r.key === p.key)), ...ready];
    if (document.visibilityState === 'visible' || !this.enabled) return;
    for (const r of ready) {
      await notify(r.title, r.body, r.key, r.date === today ? '/' : `/day/${r.date}`).catch((error) =>
        console.warn('Could not show a notification', error),
      );
    }
  }

  dismiss(reminder: Reminder) {
    this.prompts = this.prompts.filter((p) => p.key !== reminder.key);
  }
  snooze(reminder: Reminder) {
    const state = readState();
    state.snoozed[reminder.key] = Date.now() + SNOOZE;
    writeState(state);
    this.dismiss(reminder);
  }
}

export const notifier = new Notifier();
