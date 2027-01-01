import { describe, expect, it } from 'vitest';
import type { WishItem } from '../src/lib/types';
import { byPriority, carriedTo, formatMoney, parseLink, summarise, type WishView } from '../src/lib/wishlist';

const wish = (over: Partial<WishItem>, years: number[] = []): WishView => ({
  years,
  item: {
    id: 'w', createdAt: '', updatedAt: '', deletedAt: null, title: 'Thing', description: '', link: '', image: '',
    category: '', priority: 'medium', status: 'considering', estimatedCost: null, actualCost: null, purchasedOn: null, ...over,
  },
});

it('totals what remains and what was spent', () => {
  const list = [
    wish({ estimatedCost: 100.1 }), wish({ estimatedCost: 200.2, status: 'planned' }), wish({}),
    wish({ status: 'purchased', estimatedCost: 999, actualCost: 850.5, purchasedOn: '2026-05-01' }),
    wish({ status: 'purchased', purchasedOn: '2026-05-01' }),
    wish({ status: 'cancelled', estimatedCost: 5000 }),
  ];
  expect(summarise(list, null)).toEqual({ remaining: 3, estimated: 300.3, purchased: 2, spent: 850.5, unpriced: 1 });
});

it('counts a carried item once, in the later year', () => {
  const list = [wish({ estimatedCost: 300 }, [2026, 2027])];
  expect(carriedTo(list[0], 2026)).toBe(2027);
  expect(summarise(list, 2026)).toMatchObject({ remaining: 0, estimated: 0 });
  expect(summarise(list, 2027)).toMatchObject({ remaining: 1, estimated: 300 });
});

it('counts spending in the year it happened', () => {
  const list = [wish({ status: 'purchased', actualCost: 80, purchasedOn: '2027-01-02' }, [2026, 2027])];
  expect(summarise(list, 2026).spent).toBe(0);
  expect(summarise(list, 2027).spent).toBe(80);
});

it('sorts by priority, then newest', () => {
  const list = [wish({ title: 'low', priority: 'low' }), wish({ title: 'old', createdAt: '1' }), wish({ title: 'new', createdAt: '2' }), wish({ title: 'high', priority: 'high' })];
  expect(list.sort(byPriority).map((v) => v.item.title)).toEqual(['high', 'new', 'old', 'low']);
});

it('formats ringgit without needless cents', () => {
  expect(formatMoney(1200).replace(/\s/g, ' ')).toBe('RM 1,200');
  expect(formatMoney(2799.9).replace(/\s/g, ' ')).toBe('RM 2,799.90');
});

describe('links', () => {
  it('accepts web addresses, with or without the scheme', () => {
    expect(parseLink('shop.com/a?b=1')).toBe('https://shop.com/a?b=1');
    expect(parseLink(' http://shop.com ')).toBe('http://shop.com/');
  });
  it('refuses anything that could run code or is not an address', () => {
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'JaVaScript:alert(1)//a.b', 'shoes', '']) {
      expect(parseLink(bad)).toBeNull();
    }
  });
});

it('leaves items of other years, or none, out of a year', () => {
  const list = [wish({ estimatedCost: 10 }), wish({ estimatedCost: 20 }, [2026]), wish({ estimatedCost: 40 }, [2027])];
  expect(summarise(list, 2027)).toMatchObject({ remaining: 1, estimated: 40 });
  expect(summarise(list, null)).toMatchObject({ remaining: 3, estimated: 70 });
});
