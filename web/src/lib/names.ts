import { weekday } from './dates';
import { ZOHOR_TAG } from './templates';
import type { Activity, DateKey } from './types';

/** Someone who prays Zohor on Fridays, or did so once, such as when travelling, keeps the name. */
type Prayer = Pick<Activity, 'name' | 'jumaat'>;

/** What an activity is called on a date: on Fridays, Zohor is Jumaat. The server's reminders do the same. */
export const nameOn = (activity: Prayer, date: DateKey, tagIds: string[] = []) =>
  isJumaat(activity, date, tagIds) ? 'Jumaat' : activity.name;

export const isJumaat = (activity: Prayer, date: DateKey, tagIds: string[] = []) =>
  weekday(date) === 5 && isZohor(activity.name) && activity.jumaat !== false && !tagIds.includes(ZOHOR_TAG);

export const isZohor = (name: string) => /^(zohor|zuhur)$/i.test(name.trim());

/** Reciting Surah Al-Kahfi, which is asked about by how much was read. */
export const isKahfi = ({ name }: { name: string }) => /\bkahfi?\b/i.test(name);
