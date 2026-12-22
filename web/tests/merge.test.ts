import { describe, expect, it } from 'vitest';
import { merge, sameContent } from '../src/lib/merge';
import type { ActivityRecord, WishItem } from '../src/lib/types';

const wish = (over: Partial<WishItem> = {}): WishItem => ({
  id: 'w', createdAt: '1', updatedAt: '1', deletedAt: null, title: 'Shoes', description: '', link: '', image: '', category: '',
  priority: 'medium', status: 'considering', estimatedCost: null, actualCost: null, purchasedOn: null, ...over,
});
const base = wish();

describe('merge', () => {
  it('takes the only side that changed', () => {
    const mine = wish({ title: 'Boots', updatedAt: '2' });
    expect(merge('wishes', base, mine, wish({ updatedAt: '9' }))).toEqual({ row: mine });
    expect(merge('wishes', base, wish({ updatedAt: '9' }), mine)).toEqual({ row: mine });
  });

  it('combines separate edits', () => {
    const { row, other } = merge('wishes', base, wish({ title: 'Boots', updatedAt: '3' }), wish({ estimatedCost: 90, updatedAt: '2' }));
    expect(row).toMatchObject({ title: 'Boots', estimatedCost: 90, updatedAt: '3' });
    expect(other).toBeUndefined();
  });

  it('agrees when both made the same edit', () => {
    expect(merge('wishes', base, wish({ title: 'Boots', updatedAt: '3' }), wish({ title: 'Boots', updatedAt: '2' })).other).toBeUndefined();
  });

  it('uses the newer version whole and keeps the older one when they clash', () => {
    const mine = wish({ title: 'Boots', category: 'Sports', updatedAt: '2' });
    const theirs = wish({ title: 'Sandals', updatedAt: '3' });
    expect(merge('wishes', base, mine, theirs)).toEqual({ row: theirs, other: mine });
    expect(merge('wishes', base, theirs, mine)).toEqual({ row: theirs, other: mine });
  });

  it('never mixes fields that belong together', () => {
    const mine = wish({ status: 'purchased', purchasedOn: '2026-12-01', updatedAt: '3' });
    expect(merge('wishes', base, mine, wish({ actualCost: 5, updatedAt: '2' })).other).toBeDefined();
    const record = { id: 'r', createdAt: '1', updatedAt: '1', deletedAt: null, date: '2026-12-01', at: 'a', timezone: 'x', note: '' } as unknown as ActivityRecord;
    expect(merge('records', record, { ...record, date: '2026-12-02', updatedAt: '2' }, { ...record, at: 'b', updatedAt: '3' }).other).toBeDefined();
  });

  it('treats deleting something another device edited as a clash', () => {
    const gone = wish({ deletedAt: '2', updatedAt: '2' });
    const edited = wish({ title: 'Boots', updatedAt: '3' });
    expect(merge('wishes', base, gone, edited)).toEqual({ row: edited, other: gone });
    expect(merge('wishes', base, gone, base)).toEqual({ row: gone });
    expect(merge('wishes', base, gone, wish({ deletedAt: '5', updatedAt: '5' })).other).toBeUndefined();
  });

  it('compares everything when a guest signs in and there is no shared past', () => {
    expect(merge('wishes', null, wish({ updatedAt: '5' }), wish()).other).toBeUndefined();
    expect(merge('wishes', null, wish({ title: 'Boots', updatedAt: '5' }), wish()).other).toEqual(wish());
  });

  it('ignores key order and fields older versions left out', () => {
    const a = { ...base, tags: [{ x: 1, y: 2 }] };
    const b = { tags: [{ y: 2, x: 1 }], ...base, extra: null };
    expect(sameContent(a, b)).toBe(true);
    expect(sameContent(a, { ...a, tags: [] } as typeof a)).toBe(false);
  });
});
