import { newMeasure } from './measures';
import { defaultRule } from './schedule';
import type { Category, Measure, ReflectionTag, ScheduleRule } from './types';

// Built-in rows use fixed ids so every device starts with the same ones and
// signing in on a second device won't duplicate them.
const EPOCH = '2026-01-01T00:00:00.000Z';
const seed = (n: number) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  createdAt: EPOCH,
  updatedAt: EPOCH,
  deletedAt: null,
});

export const RELIGION = seed(1).id;
export const HEALTH = seed(2).id;
export const FITNESS = seed(3).id;
export const LIFESTYLE = seed(4).id;

export const SEED_CATEGORIES: Category[] = [
  { ...seed(1), name: 'Religion' },
  { ...seed(2), name: 'Health' },
  { ...seed(3), name: 'Fitness' },
  { ...seed(4), name: 'Lifestyle' },
];

export const SEED_TAGS: ReflectionTag[] = [
  { ...seed(101), label: 'Solat berjemaah', kind: 'well', categoryId: RELIGION },
  { ...seed(102), label: 'Solat di surau', kind: 'well', categoryId: RELIGION },
  { ...seed(103), label: 'Solat lewat', kind: 'improve', categoryId: RELIGION },
  { ...seed(104), label: 'Felt good', kind: 'well', categoryId: null },
  { ...seed(105), label: 'Stayed focused', kind: 'well', categoryId: null },
  { ...seed(106), label: 'Distracted', kind: 'improve', categoryId: null },
  { ...seed(107), label: 'Low energy', kind: 'improve', categoryId: null },
];

export interface Template {
  name: string;
  categoryId: string;
  measures: () => Measure[];
  rule: ScheduleRule;
}

const daily = defaultRule();
const anytime: ScheduleRule = { ...daily, kind: 'none' };
const weekly = (target: number): ScheduleRule => ({ ...daily, kind: 'weekly-target', target });
const prayer = (name: string): Template => ({
  name,
  categoryId: RELIGION,
  measures: () => [],
  rule: daily,
});

export const TEMPLATES: Template[] = [
  prayer('Subuh'),
  prayer('Zohor'),
  prayer('Asar'),
  prayer('Maghrib'),
  prayer('Isyak'),
  {
    name: 'Quran reading',
    categoryId: RELIGION,
    measures: () => [newMeasure('quantity', 'pages'), newMeasure('duration')],
    rule: daily,
  },
  {
    name: 'Swimming',
    categoryId: HEALTH,
    measures: () => [newMeasure('distance', 'm'), newMeasure('duration')],
    rule: weekly(2),
  },
  {
    name: 'Jogging',
    categoryId: HEALTH,
    measures: () => [newMeasure('distance'), newMeasure('duration')],
    rule: weekly(3),
  },
  { name: 'Push-ups', categoryId: FITNESS, measures: () => [newMeasure('reps')], rule: daily },
  { name: 'Weight', categoryId: HEALTH, measures: () => [newMeasure('weight')], rule: anytime },
  {
    name: 'Reading',
    categoryId: LIFESTYLE,
    measures: () => [newMeasure('quantity', 'pages'), newMeasure('duration')],
    rule: daily,
  },
];
