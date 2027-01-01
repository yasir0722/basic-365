import { addDays } from './dates';
import type { DateKey, Meal } from './types';

/** Earliest first. Meals without a time come last, in the order they were added. */
export const byTime = (a: Meal, b: Meal) =>
  (a.time ?? '99').localeCompare(b.time ?? '99') || a.createdAt.localeCompare(b.createdAt);

/** What has been eaten more than once in the last 60 days, most often first. */
export function frequentMeals(meals: Meal[], today: DateKey, limit = 4): string[] {
  const since = addDays(today, -60);
  const found = new Map<string, { text: string; count: number; last: string }>();
  for (const { date, text, createdAt } of meals) {
    if (date < since) continue;
    const key = text.toLowerCase();
    const seen = found.get(key) ?? { text, count: 0, last: '' };
    seen.count++;
    // Spelled the way it was written last.
    if (createdAt >= seen.last) Object.assign(seen, { text, last: createdAt });
    found.set(key, seen);
  }
  return [...found.values()]
    .filter((m) => m.count > 1)
    .sort((a, b) => b.count - a.count || b.last.localeCompare(a.last))
    .slice(0, limit)
    .map((m) => m.text);
}
