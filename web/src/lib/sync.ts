import { api, ApiError } from './api';
import { countRows, link, outgoing, readMeta, receive, setMeta, settle, type Incoming } from './db';

type Call = typeof api;
interface PullReply {
  rows: Incoming[];
  cursor: number;
  more: boolean;
  /** Changes when the server's data is replaced by a backup. */
  server?: string;
}
interface PushReply {
  results: { status: 'ok' | 'stale' | 'invalid' | 'full'; rev?: number }[];
  before: number;
  rev: number;
}

export interface SyncResult {
  /** Rows changed on this device by other devices. */
  received: number;
  /** Changes the server will not take. They stay on this device. */
  refused: number;
  full: boolean;
}

async function pullAll(call: Call, user?: string): Promise<number> {
  let received = 0;
  for (let more = true; more; ) {
    const { cursor, server } = await readMeta();
    let page: PullReply;
    try {
      page = await call<PullReply>('GET', `/sync/pull?cursor=${cursor}`);
    } catch (error) {
      if (!(error instanceof ApiError && error.code === 'cursor_ahead')) throw error;
      // The server went back to an older backup. Offer it everything again.
      const { account } = await readMeta();
      if (account) await link(account);
      continue;
    }
    if (page.server && page.server !== server) {
      const { account } = await readMeta();
      // Restored from a backup, which may lack what this device already sent.
      if (server && account) await link(account);
      await setMeta('server', page.server);
      if (server) continue;
    }
    received += await receive(page.rows, page.cursor, user);
    more = page.more;
  }
  return received;
}

/** Fetches, merges and sends until both sides agree. Safe to interrupt and repeat. */
export async function syncOnce(call: Call = api): Promise<SyncResult> {
  const user = (await readMeta()).account?.id;
  let received = await pullAll(call, user);
  const refused = new Set<string>();
  let full = false;
  let stale = 0;
  for (;;) {
    const batch = await outgoing(refused);
    if (batch.length === 0) break;
    const { results, before, rev } = await call<PushReply>('POST', '/sync/push', {
      changes: batch.map(({ table, id, base, row }) => ({ table, id, base, row })),
    });
    await settle(
      batch.flatMap((change, i) =>
        results[i].status === 'ok' ? { change, rev: results[i].rev! } : [],
      ),
      { from: before, to: rev },
      user,
    );
    batch.forEach(({ stamp }, i) => {
      if (results[i].status === 'invalid' || results[i].status === 'full') refused.add(stamp);
      if (results[i].status === 'full') full = true;
    });
    if (results.some((r) => r.status === 'stale')) {
      // Another device got in first. Merging makes the next attempt fit.
      if (++stale > 5) throw new ApiError(0, 'busy', 'Another device is syncing. This will be tried again.');
      received += await pullAll(call, user);
    }
  }
  if (refused.size === 0 && !(await readMeta()).verified) await verify(call);
  return { received, refused: refused.size, full };
}

/** After the first upload, checks that the account really holds everything. */
async function verify(call: Call) {
  const { rows } = await call<{ rows: number }>('GET', '/sync/status');
  if (rows >= (await countRows())) await setMeta('verified', true);
}
