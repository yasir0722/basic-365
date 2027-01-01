import { weekday } from './dates';
import type { DateKey } from './types';

/** What an activity is called on a date: on Fridays, Zohor is Jumaat. The server's reminders do the same. */
export const nameOn = (activity: { name: string }, date: DateKey) =>
  isJumaat(activity, date) ? 'Jumaat' : activity.name;

export const isJumaat = ({ name }: { name: string }, date: DateKey) =>
  weekday(date) === 5 && /^(zohor|zuhur)$/i.test(name.trim());

/** Reciting Surah Al-Kahfi, which is asked about by how much was read. */
export const isKahfi = ({ name }: { name: string }) => /\bkahfi?\b/i.test(name);
