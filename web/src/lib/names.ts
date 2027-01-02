import { weekday } from './dates';
import { ZOHOR_TAG } from './templates';
import type { Activity, DateKey, ScheduleRule } from './types';

/** Someone who prays Zohor on Fridays, or did so once, such as when travelling, keeps the name. */
type Prayer = Pick<Activity, 'name' | 'jumaat'>;

/** What an activity is called on a date: on Fridays, Zohor is Jumaat. The server's reminders do the same. */
export const nameOn = (activity: Prayer, date: DateKey, tagIds: string[] = []) =>
  isJumaat(activity, date, tagIds) ? 'Jumaat' : activity.name;

export const isJumaat = (activity: Prayer, date: DateKey, tagIds: string[] = []) =>
  weekday(date) === 5 && isZohor(activity.name) && activity.jumaat !== false && !tagIds.includes(ZOHOR_TAG);

export const isZohor = (name: string) => /^(zohor|zuhur)$/i.test(name.trim());

/**
 * When to be reminded of each prayer: about half an hour after the azan in
 * Malaysia. `windowMinutes` lasts until roughly the end of its time.
 */
const SOLAT: [name: RegExp, rule: Pick<ScheduleRule, 'time' | 'windowMinutes'>][] = [
  [/^su?bu?h$/i, { time: '06:30', windowMinutes: 30 }],
  [/^(zohor|zuhur)$/i, { time: '14:00', windowMinutes: 120 }],
  [/^asa?r$/i, { time: '17:00', windowMinutes: 120 }],
  [/^maghrib$/i, { time: '20:00', windowMinutes: 30 }],
  [/^(isyak?|isha)$/i, { time: '21:00', windowMinutes: 240 }],
];
/** The usual reminder time of one of the five daily prayers. */
export const solatTime = ({ name }: { name: string }) => SOLAT.find(([is]) => is.test(name.trim()))?.[1];

/** Reciting Surah Al-Kahfi, which is asked about by how much was read. */
export const isKahfi = ({ name }: { name: string }) => /\bkahfi?\b/i.test(name);
