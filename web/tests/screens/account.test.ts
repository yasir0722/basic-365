import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, expect, it, vi } from 'vitest';

// Signing in and out, against a server that answers as told.

const user = { id: 'u', email: 'a@b.co', hasPassword: true };
let answer: (path: string, signal: AbortSignal) => unknown;
let calls: string[];
let account: typeof import('../../src/lib/account.svelte').account;
let store: typeof import('../../src/lib/store.svelte').store;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  calls = [];
  localStorage.clear();
  vi.resetModules();
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = url.replace('/api/v1', '');
    calls.push(`${init.method} ${path}`);
    const body = await answer(path, init.signal!);
    return new Response(body === undefined ? null : JSON.stringify(body), { status: body === undefined ? 204 : 200 });
  });
  answer = (path) => {
    if (path.startsWith('/auth/log') && path !== '/auth/login') return undefined;
    if (path.startsWith('/auth/config')) return { pushKey: 'AAAA' };
    if (path.startsWith('/auth')) return user;
    if (path.startsWith('/sync/pull')) return { rows: [], cursor: 0, more: false, server: '1' };
    if (path === '/sync/status') return { rows: 999 };
    return undefined;
  };
  ({ store } = await import('../../src/lib/store.svelte'));
  ({ account } = await import('../../src/lib/account.svelte'));
  await store.load();
});

const quietPush = () => {
  const before = answer;
  answer = (path, signal) => (path === '/sync/push' ? new Promise((_, no) => signal.addEventListener('abort', () => no(new Error('stopped')))) : before(path, signal));
};

it('signs out at once during a slow sync, and leaves nothing behind', async () => {
  quietPush();
  await store.saveReflection(store.today, 'Private');
  void account.signIn('a@b.co', 'x');
  while (!calls.includes('POST /sync/push')) await sleep(5);
  const from = Date.now();
  await account.signOut(true);
  expect(Date.now() - from).toBeLessThan(1000);
  await sleep(50);
  await store.reload();
  expect(store.reflection(store.today)).toBe('');
  expect(account.user).toBeNull();
});

it('keeps trying to start while another window has the data', async () => {
  const { patience } = await import('../../src/lib/db');
  patience.ms = 40;
  const db = await new Promise<IDBDatabase>((resolve) => {
    const request = indexedDB.open('basic365');
    request.onsuccess = () => resolve(request.result);
  });
  const tx = db.transaction([...db.objectStoreNames], 'readwrite');
  tx.objectStore('meta').put({ key: 'account', value: user });
  let held = true;
  const spin = () => {
    if (held) tx.objectStore('meta').get('x').onsuccess = spin;
  };
  spin();
  const started = account.start();
  await sleep(150);
  expect(account.user).toBeNull();
  held = false;
  await started;
  expect(account.user).toMatchObject({ email: 'a@b.co' });
}, 8000);

it('tells the server about reminders again after signing in again', async () => {
  const subscription = { toJSON: () => ({ endpoint: 'https://push.example/x', keys: { p256dh: 'k', auth: 'a' } }), unsubscribe: async () => true };
  const pushManager = { subscribe: async () => subscription, getSubscription: async () => subscription };
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => ({ pushManager }) } });
  const { connectPush } = await import('../../src/lib/push');
  const told = () => calls.filter((c) => c === 'PUT /push/subscription').length;
  await connectPush(null);
  await connectPush(null);
  expect(told()).toBe(1);
  const push = vi.spyOn(account, 'updatePush').mockResolvedValue();
  answer = ((before) => (path: string, signal: AbortSignal) =>
    path === '/sync/push' ? Promise.reject(new Error('offline')) : before(path, signal))(answer);
  await account.signIn('a@b.co', 'x');
  push.mockRestore();
  await connectPush(null);
  expect(told()).toBe(2);
});
