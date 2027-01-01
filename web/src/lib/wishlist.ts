import type { WishItem, WishPriority, WishStatus } from './types';

export interface WishView {
  item: WishItem;
  /** Years the item is planned for, oldest first. */
  years: number[];
}

export const PRIORITIES: Record<WishPriority, string> = { high: 'High', medium: 'Medium', low: 'Low' };
export const STATUSES: Record<WishStatus, string> = {
  considering: 'Considering',
  planned: 'Planned',
  purchased: 'Purchased',
  cancelled: 'Cancelled',
};

const money = (digits: number) =>
  new Intl.NumberFormat('en-MY', {
    style: 'currency',
    currency: 'MYR',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
const whole = money(0);
const withSen = money(2);
export const formatMoney = (amount: number) =>
  (Number.isInteger(amount) ? whole : withSen).format(amount);

export const isOpen = (item: WishItem) => item.status === 'considering' || item.status === 'planned';

/** The next year an unfinished item was moved on to, if any. */
export const carriedTo = ({ item, years }: WishView, year: number) =>
  isOpen(item) ? years.find((y) => y > year) : undefined;

const RANK: Record<WishPriority, number> = { high: 0, medium: 1, low: 2 };
export const byPriority = (a: WishView, b: WishView) =>
  RANK[a.item.priority] - RANK[b.item.priority] || b.item.createdAt.localeCompare(a.item.createdAt);

export interface WishSummary {
  remaining: number;
  estimated: number;
  purchased: number;
  spent: number;
  /** Purchases without a price, so the total can admit it is incomplete. */
  unpriced: number;
}

const sum = (amounts: (number | null)[]) =>
  Math.round(amounts.reduce<number>((n, a) => n + (a ?? 0), 0) * 100) / 100;

/**
 * Totals for everything, or one year. Within a year, items carried forward
 * count only in the later year, and spending counts in the year it happened.
 */
export function summarise(views: WishView[], year: number | null): WishSummary {
  const open = views.filter((v) => isOpen(v.item) && (year === null || (v.years.includes(year) && !carriedTo(v, year))));
  const bought = views.filter(
    (v) =>
      v.item.status === 'purchased' &&
      (year === null || Number(v.item.purchasedOn?.slice(0, 4)) === year),
  );
  return {
    remaining: open.length,
    estimated: sum(open.map((v) => v.item.estimatedCost)),
    purchased: bought.length,
    spent: sum(bought.map((v) => v.item.actualCost)),
    unpriced: bought.filter((v) => v.item.actualCost === null).length,
  };
}

/** A web address that is safe to open, or null. Adds https:// when left out. */
export function parseLink(text: string): string | null {
  const value = text.trim();
  if (!value) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(value) ? value : `https://${value}`);
    const web = url.protocol === 'https:' || url.protocol === 'http:';
    return web && url.hostname.includes('.') ? url.href : null;
  } catch {
    return null;
  }
}

/** Shrinks a photo so it can be kept on the device. Re-encoding also drops its metadata. */
export async function shrinkImage(file: Blob, longest = 900): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d')!;
  // JPEG has no transparency, so clear areas would otherwise turn black.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.78);
}
