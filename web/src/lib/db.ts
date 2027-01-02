import { merge, sameContent } from './merge';
import type { Entity, TableName, Tables } from './types';

const NAME = 'basic365';
const VERSION = 7;
export const TABLES: TableName[] = [
  'categories',
  'activities',
  'schedules',
  'records',
  'statuses',
  'tags',
  'reflections',
  'goals',
  'goalActivities',
  'goalSteps',
  'events',
  'hijriStarts',
  'fasts',
  'wishes',
  'wishYears',
  'meals',
  'preferences',
];

export type Change = {
  [T in TableName]: {
    table: T;
    row: Tables[T];
    /**
     * The version a form started from, or null for none. What was saved since
     * then, by sync or another tab, is merged in instead of overwritten.
     */
    from?: Tables[T] | null;
  };
}[TableName];
export type Snapshot = { [T in TableName]: Tables[T][] };

// Bookkeeping for sync. Guests never write to these.
const SYNC_STORES = ['outbox', 'revs', 'conflicts', 'meta'] as const;

/** A change waiting to be sent. */
interface Pending {
  key: string;
  table: TableName;
  id: string;
  /** The last version the server had, for merging. Null when it had none. */
  base: Entity | null;
  /** New for every edit, so one made while sending isn't mistaken for sent. */
  stamp: string;
  /** Versions sent without an answer so far. The server may have saved one of them. */
  sent?: Entity[];
}
export interface Conflict {
  key: string;
  table: TableName;
  /** The version that was not used. */
  other: Entity;
}
export interface LinkedAccount {
  id: string;
  email: string;
  hasPassword: boolean;
}
export interface Outgoing {
  key: string;
  stamp: string;
  table: TableName;
  id: string;
  base: number;
  row: Entity;
}
export interface Incoming {
  table: TableName;
  id: string;
  rev: number;
  row: Entity;
}

const keyOf = (table: string, id: string) => `${table}/${id}`;

let connection: Promise<IDBDatabase> | null = null;

/** A newer version of the app has changed the database, so this page can't use it any more. */
export class Outdated extends Error {}
let tellOutdated = () => {};
export const whenOutdated = (tell: () => void) => void (tellOutdated = tell);

function open(): Promise<IDBDatabase> {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(NAME, VERSION);
    request.onupgradeneeded = () => {
      for (const table of TABLES) {
        if (!request.result.objectStoreNames.contains(table)) {
          request.result.createObjectStore(table, { keyPath: 'id' });
        }
      }
      for (const name of SYNC_STORES) {
        if (!request.result.objectStoreNames.contains(name)) {
          request.result.createObjectStore(name, { keyPath: 'key' });
        }
      }
      // Fetch everything again: this version may know tables the last one skipped.
      request.transaction!.objectStore('meta').delete('cursor');
    };
    request.onsuccess = () => {
      const db = request.result;
      // Let another tab running a newer version upgrade; reopen when next needed.
      db.onversionchange = (event) => {
        db.close();
        connection = null;
        if (event.newVersion) tellOutdated();
      };
      db.onclose = () => (connection = null);
      resolve(db);
    };
    request.onerror = () => {
      if (request.error?.name !== 'VersionError') return reject(request.error);
      tellOutdated();
      reject(new Outdated('The database belongs to a newer version'));
    };
  }).catch((error) => {
    connection = null;
    throw error;
  });
  return connection;
}

export async function readAll(): Promise<Snapshot> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TABLES, 'readonly');
    const requests = TABLES.map((t) => [t, tx.objectStore(t).getAll()] as const);
    tx.oncomplete = () =>
      resolve(Object.fromEntries(requests.map(([t, r]) => [t, r.result])) as unknown as Snapshot);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

const got = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** Another window or tab is holding on to the data, so nothing can be saved. */
export class StorageBusy extends Error {}

// A phone can suspend a hidden page halfway through a transaction. The data then
// stays locked for every other window, which can't save or even open. So sync,
// which can always be repeated, doesn't touch the data while the page is hidden.
let paused = false;
const syncing = new Set<IDBTransaction>();

export function pauseSync(on: boolean) {
  paused = on;
  if (!on) return;
  for (const tx of syncing) {
    try {
      tx.abort();
    } catch {
      // It had just finished.
    }
  }
}
export const isPaused = () => paused;

/** How long to wait for the data before giving up. */
export const patience = { ms: 8000 };

interface Options {
  mode?: IDBTransactionMode;
  /** Part of a sync, so it can be interrupted. */
  sync?: boolean;
}

/** Runs `work` in one transaction: all of it is saved, or none. */
async function transact<T>(
  stores: string[],
  work: (store: (name: string) => IDBObjectStore) => Promise<T>,
  { mode = 'readwrite', sync = false }: Options = {},
): Promise<T> {
  const giveUp = new StorageBusy('The data is in use elsewhere');
  let tx: IDBTransaction | undefined;
  let busy = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stop: (error: Error) => void;
  const stuck = new Promise<never>((_, reject) => (stop = reject));
  // Starts again at every step, so only standing still counts.
  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        tx?.abort();
      } catch {
        // Too late to stop: it is being saved, so the real outcome follows.
        return;
      }
      busy = true;
      stop(giveUp);
    }, patience.ms);
  };
  wait();
  try {
    const db = await Promise.race([open(), stuck]);
    if (sync && paused) throw new Error('Sync is paused');
    tx = db.transaction(stores, mode);
    if (sync) syncing.add(tx);
    return await Promise.race([
      complete(tx, (name) => {
        wait();
        return tx!.objectStore(name);
      }, work),
      stuck,
    ]);
  } catch (error) {
    // A connection that never opened would keep everything after it waiting too.
    if (busy && !tx) connection = null;
    throw busy ? giveUp : error;
  } finally {
    clearTimeout(timer);
    stuck.catch(() => {});
    if (tx) syncing.delete(tx);
  }
}

async function complete<T>(
  tx: IDBTransaction,
  store: (name: string) => IDBObjectStore,
  work: (store: (name: string) => IDBObjectStore) => Promise<T>,
): Promise<T> {
  const finished = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('The change was cancelled'));
  });
  let result: T;
  try {
    result = await work(store);
  } catch (error) {
    finished.catch(() => {});
    try {
      tx.abort();
    } catch {
      // It had already failed.
    }
    throw error;
  }
  await finished;
  return result;
}

/**
 * Writes every change or none of them, and queues them when signed in.
 * Returns the rows as stored, which may include edits merged from elsewhere.
 */
export async function write(changes: Change[]): Promise<Change[]> {
  if (changes.length === 0) return [];
  const tables = [...new Set(changes.map((c) => c.table))];
  return transact([...tables, 'outbox', 'conflicts', 'meta'], async (store) => {
    const stored: Change[] = [];
    const linked = await got(store('meta').get('account'));
    for (const { table, row: wanted, from } of changes) {
      const key = keyOf(table, wanted.id);
      const current: Entity | undefined = await got(store(table).get(wanted.id));
      let row: Entity = wanted;
      if (current && from !== undefined) {
        const merged = merge<Entity>(table, from, wanted, current);
        row = merged.row;
        // Something already deleted when a new one was started is not a clash.
        if (linked && merged.other && (from || !merged.other.deletedAt)) {
          store('conflicts').put({ key, table, other: merged.other } satisfies Conflict);
        }
      }
      stored.push({ table, row } as Change);
      if (row === current) continue;
      if (linked) {
        const waiting: Pending | undefined = await got(store('outbox').get(key));
        const base = waiting ? waiting.base : (current ?? null);
        store('outbox').put({ key, table, id: row.id, base, stamp: crypto.randomUUID(), sent: waiting?.sent } satisfies Pending);
      }
      store(table).put(row);
    }
    return stored;
  });
}

// Sync

const SYNCED = [...TABLES, ...SYNC_STORES];

export async function readMeta(): Promise<{
  account: LinkedAccount | null;
  cursor: number;
  verified: boolean;
  waiting: number;
  conflicts: Conflict[];
  /** Which copy of the server's data the cursor belongs to. */
  server: string | null;
}> {
  return transact([...SYNC_STORES], async (store) => {
    const value = async (key: string) => (await got(store('meta').get(key)))?.value;
    return {
      account: (await value('account')) ?? null,
      cursor: (await value('cursor')) ?? 0,
      verified: (await value('verified')) ?? false,
      waiting: await got(store('outbox').count()),
      conflicts: await got(store('conflicts').getAll()),
      server: (await value('server')) ?? null,
    };
  }, { mode: 'readonly' });
}

export const setMeta = (key: 'account' | 'verified' | 'server', value: unknown) =>
  transact(['meta'], async (store) => void store('meta').put({ key, value }));

/** Ties this device to an account and queues everything on it for upload. */
export const link = (account: LinkedAccount) =>
  transact(SYNCED, async (store) => {
    for (const name of SYNC_STORES) if (name !== 'conflicts') store(name).clear();
    store('meta').put({ key: 'account', value: account });
    for (const table of TABLES) {
      for (const id of await got(store(table).getAllKeys())) {
        const pending: Pending = { key: keyOf(table, String(id)), table, id: String(id), base: null, stamp: crypto.randomUUID() };
        store('outbox').put(pending);
      }
    }
  });

/** Forgets the account. The data stays unless `erase` is set. */
export const unlink = (erase: boolean) =>
  transact(SYNCED, async (store) => {
    for (const name of erase ? SYNCED : SYNC_STORES) store(name).clear();
  });

/** The next changes to send, up to a comfortable request size. */
export const outgoing = (skip: Set<string>, maxRows = 300, maxLength = 1_500_000): Promise<Outgoing[]> =>
  transact(SYNCED, async (store) => {
    const list: Outgoing[] = [];
    let length = 0;
    for (const p of (await got(store('outbox').getAll())) as Pending[]) {
      if (skip.has(p.stamp)) continue;
      const row: Entity | undefined = await got(store(p.table).get(p.id));
      if (!row) continue;
      length += JSON.stringify(row).length;
      if (list.length && (list.length >= maxRows || length > maxLength)) break;
      const base = (await got(store('revs').get(p.key)))?.rev ?? 0;
      // A lost reply must not make our own change look like someone else's.
      store('outbox').put({ ...p, sent: [...(p.sent ?? []), row].slice(-3) } satisfies Pending);
      list.push({ key: p.key, stamp: p.stamp, table: p.table, id: p.id, base, row });
    }
    return list;
  }, { sync: true });

/** Stops a sync that outlived its account, so nothing comes back after signing out. */
async function stillLinked(store: (name: string) => IDBObjectStore, user?: string) {
  if (!user) return;
  const account: LinkedAccount | undefined = (await got(store('meta').get('account')))?.value;
  if (account?.id !== user) throw new Error('This device has left the account');
}

/** Marks changes as received by the server. */
export const settle = (
  sent: { change: Outgoing; rev: number }[],
  cursor: { from: number; to: number },
  user?: string,
) =>
  transact([...SYNC_STORES], async (store) => {
    await stillLinked(store, user);
    for (const { change, rev } of sent) {
      store('revs').put({ key: change.key, rev });
      const waiting: Pending | undefined = await got(store('outbox').get(change.key));
      if (!waiting) continue;
      if (waiting.stamp === change.stamp) store('outbox').delete(change.key);
      // Edited again while it was being sent: that edit builds on this version.
      else store('outbox').put({ ...waiting, base: change.row, sent: undefined });
    }
    // Nobody else changed anything in between, so there is nothing to fetch.
    const current = (await got(store('meta').get('cursor')))?.value ?? 0;
    if (current === cursor.from) store('meta').put({ key: 'cursor', value: cursor.to });
  }, { sync: true });

/** Saves changes from the server, merging them with any made here. */
export const receive = (rows: Incoming[], cursor: number, user?: string): Promise<number> =>
  transact(SYNCED, async (store) => {
    await stillLinked(store, user);
    let changed = 0;
    for (const { table, id, rev, row: theirs } of rows) {
      if (!TABLES.includes(table)) continue;
      const key = keyOf(table, id);
      // Our own change coming back.
      if ((await got(store('revs').get(key)))?.rev >= rev) continue;
      store('revs').put({ key, rev });
      const waiting: Pending | undefined = await got(store('outbox').get(key));
      const mine: Entity | undefined = await got(store(table).get(id));
      if (!waiting || !mine) {
        store('outbox').delete(key);
        store(table).put(theirs);
        changed++;
        continue;
      }
      const ours = waiting.sent?.some((sent) => sameContent(sent, theirs));
      const { row, other } = merge(table, ours ? theirs : waiting.base, mine, theirs);
      if (other) store('conflicts').put({ key, table, other } satisfies Conflict);
      if (sameContent(row, theirs)) store('outbox').delete(key);
      else store('outbox').put({ ...waiting, base: theirs, stamp: crypto.randomUUID(), sent: undefined } satisfies Pending);
      store(table).put(row);
      changed++;
    }
    store('meta').put({ key: 'cursor', value: cursor });
    return changed;
  }, { sync: true });

export const forgetConflict = (key: string) =>
  transact(['conflicts'], async (store) => void store('conflicts').delete(key));

export const countRows = () =>
  transact(TABLES, async (store) => {
    let total = 0;
    for (const table of TABLES) total += await got(store(table).count());
    return total;
  }, { mode: 'readonly', sync: true });
