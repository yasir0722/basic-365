import type { TableName, Tables } from './types';

const NAME = 'basic365';
const VERSION = 4;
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
];

export type Change = { [T in TableName]: { table: T; row: Tables[T] } }[TableName];
export type Snapshot = { [T in TableName]: Tables[T][] };

let connection: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(NAME, VERSION);
    request.onupgradeneeded = () => {
      for (const table of TABLES) {
        if (!request.result.objectStoreNames.contains(table)) {
          request.result.createObjectStore(table, { keyPath: 'id' });
        }
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      // Let another tab running a newer version upgrade; reopen when next needed.
      db.onversionchange = () => {
        db.close();
        connection = null;
      };
      db.onclose = () => (connection = null);
      resolve(db);
    };
    request.onerror = () => reject(request.error);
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

/** Writes every change or none of them. */
export async function write(changes: Change[]): Promise<void> {
  if (changes.length === 0) return;
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([...new Set(changes.map((c) => c.table))], 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
    for (const { table, row } of changes) tx.objectStore(table).put(row);
  });
}
