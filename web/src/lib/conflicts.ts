import { formatDate, isDateKey } from './dates';
import { changedFields } from './merge';
import type { store as Store } from './store.svelte';
import type { Entity, TableName } from './types';

const NAMES: Record<TableName, string> = {
  categories: 'Category', activities: 'Activity', schedules: 'Schedule', records: 'Record', statuses: 'Status',
  tags: 'Tag', reflections: 'Reflection', goals: 'Goal', goalActivities: 'Goal activity', goalSteps: 'Goal step',
  events: 'Event', hijriStarts: 'Islamic month', fasts: 'Fast', wishes: 'Wishlist item', wishYears: 'Wishlist year',
  meals: 'Meal', preferences: 'Settings',
};
const FIELDS: Record<string, string> = {
  categoryId: 'Category', remindBefore: 'Reminder (minutes before)', jumaat: 'Jumaat on Fridays', startsOn: 'Starts', endsOn: 'Ends', tagIds: 'Tags',
  windowMinutes: 'Late after (minutes)', estimatedCost: 'Estimated cost', actualCost: 'Paid', purchasedOn: 'Bought on',
  calories: 'Calories', calorieTarget: 'Calories a day',
  at: 'Time', kind: 'Type', baseline: 'Starting point', image: 'Photo', measures: 'What to record', values: 'Measurements',
};
/** Always changes along with something clearer. */
const HIDDEN = ['timezone'];

const day = (key: string) => formatDate(key, { day: 'numeric', month: 'short', year: 'numeric' });

function show(field: string, value: unknown, store: typeof Store): string {
  if (value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length)) return 'None';
  if (field === 'image') return 'A photo';
  if (field === 'categoryId') return store.categoryName(String(value));
  if (field === 'tagIds') return (value as string[]).map((id) => store.tag(id)?.label ?? 'Removed tag').join(', ');
  if (field === 'at') return new Date(String(value)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (field === 'values') return (value as { value: number; unit: string }[]).map((v) => `${v.value} ${v.unit}`.trim()).join(', ');
  if (field === 'measures') return (value as { kind: string; unit: string }[]).map((m) => (m.unit ? `${m.kind} (${m.unit})` : m.kind)).join(', ');
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string' && isDateKey(value)) return day(value);
  return Array.isArray(value) ? value.join(', ') : String(value);
}

/** Puts a clash into words: what it is, and how the two versions differ. */
export function describeConflict(table: TableName, current: Entity, other: Entity, store: typeof Store) {
  const row = current as Entity & Record<string, string | undefined>;
  const name = row.title ?? row.name ?? row.label ?? (row.activityId && store.activity(row.activityId)?.name);
  const when = row.date && table !== 'events' ? day(row.date) : '';
  const title = [NAMES[table], name, when].filter(Boolean).join(' · ');
  if (!current.deletedAt !== !other.deletedAt) {
    return {
      title,
      differences: [{ label: 'This item', current: current.deletedAt ? 'Deleted' : 'Kept', other: other.deletedAt ? 'Deleted' : 'Kept' }],
    };
  }
  const differences = changedFields(current, other)
    .filter((f) => !HIDDEN.includes(f))
    .map((f) => ({
      label: FIELDS[f] ?? f[0].toUpperCase() + f.slice(1),
      current: show(f, (current as never)[f], store),
      other: show(f, (other as never)[f], store),
    }));
  return { title, differences };
}
