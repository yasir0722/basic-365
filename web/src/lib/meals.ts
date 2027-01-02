import { addDays } from './dates';
import type { DateKey, Meal } from './types';

/** Earliest first. Meals without a time come last, in the order they were added. */
export const byTime = (a: Meal, b: Meal) =>
  (a.time ?? '99').localeCompare(b.time ?? '99') || a.createdAt.localeCompare(b.createdAt);

export interface FrequentMeal {
  text: string;
  /** What it was estimated at last time. */
  calories: number | null;
}

export const MAX_CALORIES = 20_000;

/** Null when nothing eaten has an estimate, which is different from 0. */
export function totalCalories(meals: Meal[]): number | null {
  const known = meals.flatMap((m) => m.calories ?? []);
  return known.length ? known.reduce((sum, n) => sum + n, 0) : null;
}

/** What has been eaten more than once in the last 60 days, most often first. */
export function frequentMeals(meals: Meal[], today: DateKey, limit = 4): FrequentMeal[] {
  const since = addDays(today, -60);
  const found = new Map<string, FrequentMeal & { count: number; last: string; estimated: string }>();
  for (const { date, text, createdAt, calories = null } of meals) {
    if (date < since) continue;
    const key = text.toLowerCase();
    const seen = found.get(key) ?? { text, calories: null, count: 0, last: '', estimated: '' };
    seen.count++;
    // Spelled the way it was written last.
    if (createdAt >= seen.last) Object.assign(seen, { text, last: createdAt });
    if (calories !== null && createdAt >= seen.estimated) Object.assign(seen, { calories, estimated: createdAt });
    found.set(key, seen);
  }
  return [...found.values()]
    .filter((m) => m.count > 1)
    .sort((a, b) => b.count - a.count || b.last.localeCompare(a.last))
    .slice(0, limit)
    .map(({ text, calories }) => ({ text, calories }));
}
