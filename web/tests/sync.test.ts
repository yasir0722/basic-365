import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Store as StoreType } from '../src/lib/store.svelte';

// Several devices against a small copy of the server's rules.

class FakeServer {
  rows = new Map<string, { table: string; id: string; rev: number; row: any }>();
  rev = 0;
  pushes = 0;
  /** Runs before a request is handled. */
  before: (path: string) => void | Promise<void> = () => {};
  /** Drops the reply after handling it, like a connection that breaks. */
  loseReply = false;
  /** Changes when a backup is restored. */
  copy = '1';
  invalid = (_row: any) => false;
  /** Each device has its own copy of this class and only recognises that one. */
  ApiError: any = Error;

  call = async (_method: string, path: string, body?: any): Promise<any> => {
    await this.before(path);
    const reply = this.handle(path, structuredClone(body));
    if (this.loseReply && path === '/sync/push') {
      this.loseReply = false;
      throw new Error('connection lost');
    }
    return structuredClone(reply);
  };
  handle(path: string, body: any) {
    if (path === '/sync/status') return { rows: this.rows.size, rev: this.rev };
    if (path.startsWith('/sync/pull')) {
      const cursor = Number(path.split('=')[1]);
      if (cursor > this.rev) throw new this.ApiError(409, 'cursor_ahead', '');
      const newer = [...this.rows.values()].filter((r) => r.rev > cursor).sort((a, b) => a.rev - b.rev);
      const rows = newer.slice(0, 5);
      return { rows, cursor: rows.at(-1)?.rev ?? cursor, more: newer.length > 5, server: this.copy };
    }
    this.pushes++;
    const before = this.rev;
    const results = body.changes.map((c: any) => {
      const key = `${c.table}/${c.id}`;
      const have = this.rows.get(key);
      if (this.invalid(c.row)) return { status: 'invalid' };
      if (have && JSON.stringify(have.row) === JSON.stringify(c.row)) return { status: 'ok', rev: have.rev };
      if ((have?.rev ?? 0) !== c.base) return { status: 'stale' };
      this.rows.set(key, { table: c.table, id: c.id, rev: ++this.rev, row: c.row });
      return { status: 'ok', rev: this.rev };
    });
    return { results, before, rev: this.rev };
  }
}

const account = { id: 'u', email: 'a@b.co', hasPassword: true };
let server: FakeServer;
let clock = Date.parse('2026-12-22T01:00:00Z');

/** Each device has its own database and its own copy of the app. */
async function device() {
  const indexedDB = new IDBFactory();
  const use = () => (globalThis.indexedDB = indexedDB);
  use();
  vi.resetModules();
  const db = await import('../src/lib/db');
  const { syncOnce } = await import('../src/lib/sync');
  const { ApiError } = await import('../src/lib/api');
  const { Store } = await import('../src/lib/store.svelte');
  const store: StoreType = new Store();
  await store.load();
  return {
    db,
    store,
    signIn: () => db.link(account),
    async sync() {
      vi.setSystemTime((clock += 1000));
      server.ApiError = ApiError;
      const result = await syncOnce(server.call as never);
      await store.reload();
      return result;
    },
    /** Later edits get later times. */
    async edit<T>(work: (s: StoreType) => Promise<T>) {
      vi.setSystemTime((clock += 1000));
      return work(store);
    },
  };
}
const rename = (id: string, title: string) => (s: StoreType) => {
  const { item, years } = s.wish(id)!;
  return s.saveWish(item, { ...item, title }, years);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: clock });
  server = new FakeServer();
});

it('leaves guests alone', async () => {
  const a = await device();
  await a.store.addWish('Shoes', 2026);
  expect(await a.db.readMeta()).toMatchObject({ account: null, waiting: 0 });
});

it('uploads what a guest had, checks it, and shows it on a second device', async () => {
  const a = await device();
  await a.edit((s) => s.addWish('Shoes', 2026));
  await a.signIn();
  await a.sync();
  expect(await a.db.readMeta()).toMatchObject({ waiting: 0, verified: true, conflicts: [] });
  const b = await device();
  await b.edit((s) => s.addWish('Camera', null));
  await b.signIn();
  await b.sync();
  await a.sync();
  for (const d of [a, b]) {
    expect(d.store.wishes.map((w) => w.item.title).sort()).toEqual(['Camera', 'Shoes']);
    expect(d.store.categories).toHaveLength(4); // built-in rows aren't doubled
    expect((await d.db.readMeta()).conflicts).toEqual([]);
  }
  const sent = server.pushes;
  await a.sync();
  await b.sync();
  expect(server.pushes).toBe(sent); // settled: nothing left to say
});

async function pair() {
  const a = await device();
  const b = await device();
  const { id } = await a.edit((s) => s.addWish('Shoes', 2026));
  for (const d of [a, b]) {
    await d.signIn();
    await d.sync();
  }
  return { a, b, id };
}

it('combines separate offline edits', async () => {
  const { a, b, id } = await pair();
  await a.edit(rename(id, 'Boots'));
  await b.edit((s) => s.saveWish(s.wish(id)!.item, { ...s.wish(id)!.item, estimatedCost: 90 }, [2026]));
  await a.sync();
  await b.sync();
  await a.sync();
  for (const d of [a, b]) expect(d.store.wish(id)?.item).toMatchObject({ title: 'Boots', estimatedCost: 90 });
  expect((await b.db.readMeta()).conflicts).toEqual([]);
});

it('keeps the losing version of a clash and lets the user choose it', async () => {
  const { a, b, id } = await pair();
  await b.edit(rename(id, 'Sandals'));
  await a.edit(rename(id, 'Boots'));
  await a.sync();
  await b.sync();
  expect(b.store.wish(id)?.item.title).toBe('Boots');
  const [conflict] = (await b.db.readMeta()).conflicts;
  expect(conflict.other).toMatchObject({ title: 'Sandals' });
  await b.edit((s) => s.useVersion(conflict.table, conflict.other));
  await b.db.forgetConflict(conflict.key);
  await b.sync();
  await a.sync();
  expect(a.store.wish(id)?.item.title).toBe('Sandals');
  expect((await a.db.readMeta()).conflicts).toEqual([]);
});

it('sends deletions', async () => {
  const { a, b, id } = await pair();
  await a.edit((s) => s.deleteWish(s.wish(id)!));
  await a.sync();
  await b.sync();
  expect(b.store.wishes).toEqual([]);
});

it('repeats a push safely when the reply is lost', async () => {
  const { a, b, id } = await pair();
  await a.edit(rename(id, 'Boots'));
  server.loseReply = true;
  await expect(a.sync()).rejects.toThrow('connection lost');
  await b.sync();
  await b.edit(rename(id, 'Sandals')); // built on the change that did arrive
  await b.sync();
  await a.sync();
  expect(a.store.wish(id)?.item.title).toBe('Sandals');
  expect(server.rows.size).toBe(await a.db.countRows());
});

it('keeps an edit made while a push is under way', async () => {
  const { a, b, id } = await pair();
  await a.edit(rename(id, 'Boots'));
  let once = true;
  server.before = async (path) => {
    if (path !== '/sync/push' || !once) return;
    once = false;
    await a.edit(rename(id, 'Trainers'));
  };
  await a.sync();
  await b.sync();
  expect(b.store.wish(id)?.item.title).toBe('Trainers');
  expect(await a.db.readMeta()).toMatchObject({ waiting: 0, conflicts: [] });
});

it('merges when another device pushes between the pull and the push', async () => {
  const { a, b, id } = await pair();
  await a.edit(rename(id, 'Boots'));
  await b.edit((s) => s.saveWish(s.wish(id)!.item, { ...s.wish(id)!.item, category: 'Sports' }, [2026]));
  let once = true;
  server.before = async (path) => {
    if (path !== '/sync/push' || !once) return;
    once = false;
    await b.sync();
  };
  await a.sync();
  expect(a.store.wish(id)?.item).toMatchObject({ title: 'Boots', category: 'Sports' });
});

it('gets past a row the server refuses', async () => {
  const { a, b } = await pair();
  server.invalid = (row) => row.title === 'Bad';
  await a.edit((s) => s.addWish('Bad', null));
  await a.edit((s) => s.addWish('Good', null));
  expect(await a.sync()).toMatchObject({ refused: 1 });
  await b.sync();
  expect(b.store.wishes.map((w) => w.item.title).sort()).toEqual(['Good', 'Shoes']);
  expect(a.store.wishes).toHaveLength(3);
});

it('starts over when the server was restored from an older backup', async () => {
  const { a, id } = await pair();
  await a.edit(rename(id, 'Boots'));
  await a.sync();
  server.rows.clear();
  server.rev = 0;
  await a.sync();
  expect(server.rows.size).toBe(await a.db.countRows());
  expect(server.rows.get(`wishes/${id}`)?.row.title).toBe('Boots');
  expect(await a.db.readMeta()).toMatchObject({ waiting: 0, conflicts: [], verified: true });
});

it('removes everything when asked to on sign-out, or keeps it', async () => {
  const { a, b, id } = await pair();
  await a.db.unlink(false);
  await a.store.reload();
  expect(a.store.wish(id)).toBeDefined();
  expect(await a.db.readMeta()).toMatchObject({ account: null, waiting: 0 });
  await b.db.unlink(true);
  await b.store.load();
  expect(b.store.wishes).toEqual([]);
  expect(b.store.categories).toHaveLength(4);
});

/** A form that was open while another device's edit arrived. */
async function staleForm() {
  const a = await device();
  const { id } = await a.edit((s) => s.addWish('Shoes', 2026));
  await a.signIn();
  await a.sync();
  const b = await device();
  await b.signIn();
  await b.sync();
  return { a, b, id, opened: b.store.wish(id)! };
}

it('keeps what another device added while a form was open', async () => {
  const { a, b, id, opened } = await staleForm();
  await a.edit((s) => s.saveWish(s.wish(id)!.item, { ...s.wish(id)!.item, estimatedCost: 90, description: 'Blue' }, [2026, 2027]));
  await a.sync();
  await b.sync();
  await b.edit((s) => s.saveWish(opened.item, { ...opened.item, title: 'Boots' }, [...opened.years, 2028], opened.years));
  await b.sync();
  await a.sync();
  for (const { store, db } of [a, b]) {
    expect(store.wish(id)).toMatchObject({ item: { title: 'Boots', estimatedCost: 90, description: 'Blue' }, years: [2026, 2027, 2028] });
    expect((await db.readMeta()).conflicts).toEqual([]);
  }
});

it('offers both versions when a form changed the same thing as another device', async () => {
  const { a, b, id, opened } = await staleForm();
  await a.edit(rename(id, 'Trainers'));
  await a.sync();
  await b.sync();
  await b.edit((s) => s.saveWish(opened.item, { ...opened.item, title: 'Boots' }, opened.years, opened.years));
  expect(b.store.wish(id)!.item.title).toBe('Boots');
  expect((await b.db.readMeta()).conflicts).toMatchObject([{ other: { title: 'Trainers' } }]);
});

it('changes nothing when a form is saved untouched', async () => {
  const { a, b, id, opened } = await staleForm();
  await a.edit(rename(id, 'Trainers'));
  await a.sync();
  await b.sync();
  await b.edit((s) => s.saveWish(opened.item, { ...opened.item }, opened.years, opened.years));
  expect(b.store.wish(id)!.item.title).toBe('Trainers');
  expect(await b.db.readMeta()).toMatchObject({ waiting: 0, conflicts: [] });
});

it('never loses a reflection written on another device', async () => {
  const a = await device();
  const b = await device();
  await a.signIn();
  await a.sync();
  await b.signIn();
  await b.sync();
  const day = '2026-12-22';
  const empty = b.store.reflectionRow(day);
  await a.edit((s) => s.saveReflection(day, 'From laptop'));
  await a.sync();
  await b.sync();
  const first = await b.edit((s) => s.saveReflection(day, 'From', empty));
  await b.edit((s) => s.saveReflection(day, 'From phone', first));
  await b.sync();
  expect(b.store.reflection(day)).toBe('From phone');
  expect((await b.db.readMeta()).conflicts).toMatchObject([{ other: { text: 'From laptop' } }]);
});

it('does not call it a clash when a cleared reflection is written again', async () => {
  const a = await device();
  await a.signIn();
  await a.edit((s) => s.saveReflection('2026-12-22', 'One'));
  await a.edit((s) => s.saveReflection('2026-12-22', ''));
  await a.edit((s) => s.saveReflection('2026-12-22', 'One'));
  expect(a.store.reflection('2026-12-22')).toBe('One');
  expect((await a.db.readMeta()).conflicts).toEqual([]);
});

it('does not mistake its own change for another device when the reply was lost', async () => {
  const { a, b, id } = await pair();
  await a.edit(rename(id, 'Boots'));
  server.loseReply = true;
  await expect(a.sync()).rejects.toThrow('connection lost');
  await a.edit(rename(id, 'Trainers'));
  await a.sync();
  await b.sync();
  for (const d of [a, b]) {
    expect(d.store.wish(id)?.item.title).toBe('Trainers');
    expect((await d.db.readMeta()).conflicts).toEqual([]);
  }
});

it('sends everything again after a restore, even when another device has caught up', async () => {
  const { a, b, id } = await pair();
  const backup = structuredClone([...server.rows]);
  const { rev } = server;
  await a.edit(rename(id, 'Boots'));
  await a.sync();
  server.rows = new Map(backup);
  server.rev = rev;
  server.copy = '2';
  // The other device moves the server past what this one has seen.
  for (const title of ['One', 'Two', 'Three']) await b.edit((s) => s.addWish(title, null));
  await b.sync();
  await a.sync();
  expect(server.rows.get(`wishes/${id}`)?.row.title).toBe('Boots');
  expect(a.store.wishes).toHaveLength(4);
});

it('lets nothing back in once the account has been left', async () => {
  const { a, id } = await pair();
  const row = server.rows.get(`wishes/${id}`)!;
  await a.db.unlink(true);
  await expect(a.db.receive([{ ...row, rev: 99 } as never], 99, 'u')).rejects.toThrow('left the account');
  await expect(a.db.settle([], { from: 0, to: 9 }, 'u')).rejects.toThrow('left the account');
  await a.store.reload();
  expect(a.store.wishes).toEqual([]);
  expect((await a.db.readMeta()).cursor).toBe(0);
});
