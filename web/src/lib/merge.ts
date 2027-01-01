import type { Entity, TableName } from './types';

type Row = Entity & Record<string, unknown>;

/** Fields that only make sense together, so they are never taken from different versions. */
const TOGETHER: Partial<Record<TableName, string[]>> = {
  records: ['date', 'at', 'timezone'],
  schedules: ['kind', 'days', 'target', 'time', 'windowMinutes'],
  goals: ['kind', 'measure', 'unit', 'target', 'baseline'],
  events: ['date', 'repeats'],
  fasts: ['type', 'label'],
  meals: ['date', 'time'],
  wishes: ['status', 'actualCost', 'purchasedOn'],
};
const BOOKKEEPING = ['id', 'createdAt', 'updatedAt', 'deletedAt'];

/** Compares by content. A missing field equals null, as older versions left some out. */
function equal(a: unknown, b: unknown): boolean {
  if (a === b || (a ?? null) === (b ?? null)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => equal((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

export const changedFields = (a: Entity, b: Entity) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
    (k) => !BOOKKEEPING.includes(k) && !equal((a as Row)[k], (b as Row)[k]),
  );

export const sameContent = (a: Entity, b: Entity) =>
  !a.deletedAt === !b.deletedAt && changedFields(a, b).length === 0;

export interface Merged<T> {
  row: T;
  /** The version that lost, when both sides changed the same thing. */
  other?: T;
}

/**
 * Joins two versions that grew from `base` (null when there is none, as when a
 * guest signs in). Separate edits are combined; otherwise the newer version is
 * used whole and the older one is handed back, so nothing disappears silently.
 */
export function merge<T extends Entity>(table: TableName, base: T | null, mine: T, theirs: T): Merged<T> {
  if (sameContent(mine, theirs)) return { row: theirs };
  if (base && sameContent(mine, base)) return { row: theirs };
  if (base && sameContent(theirs, base)) return { row: mine };

  const group = (field: string) => (TOGETHER[table]?.includes(field) ? 'together' : field);
  if (base && !mine.deletedAt && !theirs.deletedAt && !base.deletedAt) {
    const ours = changedFields(base, mine);
    const touched = new Set(changedFields(base, theirs).map(group));
    const clash = changedFields(mine, theirs).some((f) => ours.includes(f) && touched.has(group(f)));
    if (!clash) {
      const changes = Object.fromEntries(ours.map((f) => [f, (mine as unknown as Row)[f]]));
      const updatedAt = mine.updatedAt > theirs.updatedAt ? mine.updatedAt : theirs.updatedAt;
      return { row: { ...theirs, ...changes, updatedAt } };
    }
  }
  // Built-in rows carry a fixed old date, so anything the user did is newer.
  return mine.updatedAt > theirs.updatedAt ? { row: mine, other: theirs } : { row: theirs, other: mine };
}
