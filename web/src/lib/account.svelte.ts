import { api, ApiError } from './api';
import { forgetConflict, link, readMeta, setMeta, unlink, type Conflict, type LinkedAccount } from './db';
import { notifier } from './notifier.svelte';
import { connectPush, disconnectPush } from './push';
import { store } from './store.svelte';
import { syncOnce } from './sync';
import { ui } from './ui.svelte';

/** One sync at a time across tabs. Without it, each tab still keeps to one. */
let queue: Promise<unknown> = Promise.resolve();
function exclusively<T>(work: () => Promise<T>): Promise<T> {
  if (navigator.locks) return navigator.locks.request('basic365-sync', work) as Promise<T>;
  const next = queue.then(work, work);
  queue = next.catch(() => {});
  return next;
}

/** New data arriving under an open form would be overwritten when it is saved. */
const isEditing = () =>
  !!document.querySelector('dialog[open]') ||
  /\/(edit|new)$/.test(location.hash) ||
  document.activeElement instanceof HTMLTextAreaElement;

class Account {
  user = $state.raw<LinkedAccount | null>(null);
  state = $state<'idle' | 'syncing' | 'offline' | 'signed-out' | 'error'>('idle');
  waiting = $state(0);
  verified = $state(false);
  refused = $state(0);
  full = $state(false);
  syncedAt = $state.raw<Date | null>(null);
  /** This device gets reminders from the server, even with the app closed. */
  pushOn = $state(false);
  #conflicts = $state.raw<Conflict[]>([]);
  #timer: ReturnType<typeof setTimeout> | undefined;
  #running = false;
  #again = false;

  /** Clashes that still differ from what is stored now. */
  conflicts = $derived(
    this.#conflicts.flatMap((conflict) => {
      const current = store.row(conflict.table, conflict.other.id);
      return current ? { ...conflict, current } : [];
    }),
  );

  async start() {
    await this.#refresh();
    if (location.hash.startsWith('#/account/')) await this.#returnFromGoogle();
    store.onchange = () => this.#soon();
    if (this.user) this.sync();
  }

  watch() {
    const now = () => document.visibilityState === 'visible' && this.sync();
    const timer = setInterval(now, 60_000);
    addEventListener('online', now);
    document.addEventListener('visibilitychange', now);
    return () => {
      clearInterval(timer);
      removeEventListener('online', now);
      document.removeEventListener('visibilitychange', now);
    };
  }

  async #refresh() {
    const meta = await readMeta();
    this.user = meta.account;
    this.waiting = meta.waiting;
    this.verified = meta.verified;
    this.#conflicts = meta.conflicts;
  }

  #soon(delay = 1500) {
    if (!this.user) return;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.sync(), delay);
  }

  /** `asked` is set when the user presses the button. */
  async sync(asked = false): Promise<void> {
    if (!this.user || (this.state === 'signed-out' && !asked)) return;
    if (this.#running) {
      this.#again = true;
      return;
    }
    if (!asked && isEditing()) return this.#soon(5000);
    this.#running = true;
    this.state = 'syncing';
    try {
      const before = this.#conflicts.length;
      const result = await exclusively(async () => {
        // Another tab may have signed out in the meantime.
        if (!(await readMeta()).account) return null;
        return syncOnce();
      });
      if (result) {
        if (result.received) {
          await store.reload();
          store.announce();
        }
        this.refused = result.refused;
        this.full = result.full;
        this.syncedAt = new Date();
      }
      this.state = 'idle';
      await this.#refresh();
      if (this.#conflicts.length > before) {
        ui.say('Something was changed on two devices', [{ label: 'Review', run: () => ui.go('/account') }]);
      }
      if (this.user) await this.updatePush();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) this.state = 'signed-out';
      else if (error instanceof ApiError && error.status === 0) this.state = 'offline';
      else {
        console.error('Sync failed', error);
        this.state = 'error';
      }
      // Part of it may have been saved.
      await Promise.all([store.reload(), this.#refresh()]).catch(() => {});
    } finally {
      this.#running = false;
      if (this.#again) {
        this.#again = false;
        this.#soon();
      }
    }
  }

  // Signing in and out. These throw an ApiError with a message to show.

  register = async (email: string, password: string) =>
    this.#enter(await api<LinkedAccount>('POST', '/auth/register', { email, password }));
  signIn = async (email: string, password: string) =>
    this.#enter(await api<LinkedAccount>('POST', '/auth/login', { email, password }));

  async #enter(user: LinkedAccount) {
    const linked = (await readMeta()).account;
    if (linked && linked.id !== user.id) {
      // Joining would mix two people's data.
      await api('POST', '/auth/logout');
      throw new ApiError(409, 'other_account', `This device holds data for ${linked.email}. Sign in with that account, or disconnect it first.`);
    }
    if (linked) await setMeta('account', user);
    else await exclusively(() => link(user));
    this.state = 'idle';
    await this.#refresh();
    await this.sync(true);
  }

  async #returnFromGoogle() {
    const outcome = location.hash.split('/')[2];
    ui.go('/account', true);
    if (outcome === 'welcome') {
      try {
        await this.#enter(await api<LinkedAccount>('GET', '/auth/me'));
      } catch (error) {
        ui.say(error instanceof ApiError ? error.message : 'Signing in didn’t work. Try again.');
      }
    } else if (outcome === 'google-exists') {
      ui.say('That email already has an account with a password. Sign in with the password instead.');
    } else ui.say('Signing in with Google didn’t work. Try again.');
  }

  /** `erase` also removes the data from this device. */
  async signOut(erase: boolean) {
    await api('POST', '/auth/logout').catch((error) => {
      // An ended session is already signed out.
      if (!(error instanceof ApiError && error.status === 401)) throw error;
    });
    await this.#leave(erase);
  }

  /** For a session that has ended: carries on as a guest with the data. */
  disconnect = () => this.#leave(false);

  async deleteAccount(proof: { password?: string; email?: string }) {
    await api('DELETE', '/auth/me', proof);
    await this.#leave(false);
  }

  async #leave(erase: boolean) {
    clearTimeout(this.#timer);
    await exclusively(() => unlink(erase));
    await disconnectPush();
    this.pushOn = false;
    this.state = 'idle';
    this.syncedAt = null;
    this.refused = 0;
    await this.#refresh();
    if (erase) await store.load();
    store.announce();
  }

  changePassword = (current: string, next: string) => api<null>('POST', '/auth/password', { current, next });
  signOutOthers = () => api<{ signedOut: number }>('POST', '/auth/logout-others');

  /** Settles a clash. `other` brings back the version that wasn't used. */
  async settle(conflict: Conflict, other: boolean) {
    if (other) await store.useVersion(conflict.table, conflict.other);
    await forgetConflict(conflict.key);
    await this.#refresh();
  }

  async updatePush() {
    try {
      this.pushOn = notifier.enabled ? await connectPush(notifier.checkInTime || null) : false;
      if (!notifier.enabled) await disconnectPush(true);
    } catch (error) {
      console.warn('Push reminders are unavailable', error);
      this.pushOn = false;
    }
  }
}

export const account = new Account();
