import { addDays, weekStart } from './dates';
import type { DateKey } from './types';

export interface Completion {
  done: number;
  total: number;
}

/** 0 is "scheduled, none done"; 1 to 4 deepen, and 4 means everything was done. */
export function level({ done, total }: Completion): 0 | 1 | 2 | 3 | 4 {
  if (done === 0) return 0;
  if (done >= total) return 4;
  const share = done / total;
  return share <= 1 / 3 ? 1 : share <= 2 / 3 ? 2 : 3;
}

/** Monday-first columns covering a year. Days outside it are null. */
export function yearGrid(year: number): (DateKey | null)[][] {
  const last = `${year}-12-31`;
  const weeks: (DateKey | null)[][] = [];
  for (let start = weekStart(`${year}-01-01`); start <= last; start = addDays(start, 7)) {
    weeks.push(
      Array.from({ length: 7 }, (_, i) => {
        const date = addDays(start, i);
        return date.startsWith(`${year}-`) ? date : null;
      }),
    );
  }
  return weeks;
}
