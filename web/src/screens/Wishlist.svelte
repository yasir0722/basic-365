<script lang="ts">
  import PlanTabs from '../components/PlanTabs.svelte';
  import WishSheet from '../components/WishSheet.svelte';
  import { store } from '../lib/store.svelte';
  import { attempt, attemptOnce, keepStorage, ui } from '../lib/ui.svelte';
  import { byPriority, carriedTo, formatMoney, isOpen, PRIORITIES, STATUSES, summarise, type WishView } from '../lib/wishlist';

  const thisYear = $derived(Number(store.today.slice(0, 4)));
  let year = $state<number | null>(null);
  let title = $state('');
  let editing = $state<string | null>(null);

  const years = $derived(
    [...new Set([thisYear, thisYear + 1, ...store.wishes.flatMap((w) => w.years)])].sort((a, b) => a - b),
  );
  const shown = $derived(
    store.wishes.filter((w) => year === null || w.years.includes(year)).sort(byPriority),
  );
  const moved = $derived(year === null ? [] : shown.filter((w) => carriedTo(w, year!)));
  const open = $derived(shown.filter((w) => isOpen(w.item) && !moved.includes(w)));
  const purchased = $derived(
    shown
      .filter((w) => w.item.status === 'purchased')
      .sort((a, b) => (b.item.purchasedOn ?? '').localeCompare(a.item.purchasedOn ?? '')),
  );
  const cancelled = $derived(shown.filter((w) => w.item.status === 'cancelled'));
  const totals = $derived(summarise(store.wishes, year));
  // An old list is brought up to date, not into another year that has passed.
  const nextYear = $derived(year === null ? null : Math.max(year + 1, thisYear));
  const editingView = $derived(editing ? store.wish(editing) : undefined);

  async function add(event: SubmitEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    await attemptOnce('wish', async () => {
      const item = await store.addWish(title, year);
      title = '';
      keepStorage();
      ui.say(`${item.title} added`, [{ label: 'Add details', run: () => (editing = item.id) }]);
    });
  }
  function carry(views: WishView[], to: number) {
    return attempt(async () => {
      const changed = await store.carryForward(views, to);
      ui.say(`${changed.length} carried to ${to}`, [
        { label: 'Undo', run: () => attempt(() => store.undoCarry(changed)) },
      ]);
    });
  }
  const detail = ({ item, years }: WishView) =>
    [
      item.status === 'purchased'
        ? `Bought ${item.purchasedOn?.slice(0, 4)}`
        : `${STATUSES[item.status]} · ${PRIORITIES[item.priority]} priority`,
      item.category,
      year === null && item.status !== 'purchased' ? years.join(', ') : '',
    ]
      .filter(Boolean)
      .join(' · ');
</script>

{#snippet row(view: WishView, note?: string)}
  {const price = $derived(view.item.status === 'purchased' ? view.item.actualCost : view.item.estimatedCost)}
  <li>
    <button class="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left" onclick={() => (editing = view.item.id)}>
      {#if view.item.image}<img src={view.item.image} alt="" class="size-11 shrink-0 rounded-md object-cover" />{/if}
      <span class="min-w-0 flex-1">
        <span class="block font-medium break-words">{view.item.title}</span>
        <span class="block text-sm text-muted">{note ?? detail(view)}</span>
      </span>
      {#if price !== null}<span class="shrink-0 tabular-nums">{formatMoney(price)}</span>{/if}
    </button>
  </li>
{/snippet}

<PlanTabs current="Wishlist" />

<form class="mt-5 flex gap-2" onsubmit={add}>
  <label class="flex-1">
    <span class="sr-only">What would you like?</span>
    <input class="input" maxlength="120" autocomplete="off" placeholder="What would you like?" bind:value={title} />
  </label>
  <button class="btn btn-primary disabled:opacity-50" disabled={!title.trim()}>Add</button>
</form>

<div class="mt-4 flex flex-wrap gap-2" role="group" aria-label="Year">
  <button class="chip" aria-pressed={year === null} onclick={() => (year = null)}>All</button>
  {#each years as y (y)}
    <button class="chip tabular-nums" aria-pressed={year === y} onclick={() => (year = y)}>{y}</button>
  {/each}
</div>

{#if store.wishes.length}
  <dl class="mt-5 grid grid-cols-2 gap-3">
    <div class="panel px-4 py-3">
      <dt class="text-sm text-muted">{totals.remaining} still wanted</dt>
      <dd class="text-xl font-semibold tabular-nums">{formatMoney(totals.estimated)}</dd>
      <dd class="text-sm text-muted">estimated</dd>
    </div>
    <div class="panel px-4 py-3">
      <dt class="text-sm text-muted">{totals.purchased} purchased</dt>
      <dd class="text-xl font-semibold tabular-nums">{formatMoney(totals.spent)}</dd>
      <dd class="text-sm text-muted">spent{totals.unpriced ? `, ${totals.unpriced} without a price` : ''}</dd>
    </div>
  </dl>
{/if}

{#if open.length}
  <section class="mt-6">
    <h2 class="heading mb-2">Still wanted</h2>
    <ul class="panel divide-y divide-line">
      {#each open as view (view.item.id)}{@render row(view)}{/each}
    </ul>
    {#if year !== null && nextYear !== null && year <= thisYear}
      <button class="btn-text mt-1 -ml-2" onclick={() => carry(open, nextYear!)}
        >Carry {open.length === 1 ? 'this' : `all ${open.length}`} to {nextYear}</button
      >
    {/if}
  </section>
{:else if store.wishes.length === 0}
  <p class="mt-6 text-muted">
    Keep things here that you’d like to buy, own or experience. A name is enough to start; add a price, link or photo
    whenever you like.
  </p>
{:else if shown.length === 0}
  <p class="mt-6 text-muted">
    Nothing is on the {year} list yet. Add something above, or open an item in All to put it on this year.
  </p>
{/if}

{#if purchased.length}
  <section class="mt-6">
    <h2 class="heading mb-2">Purchased</h2>
    <ul class="panel divide-y divide-line">
      {#each purchased as view (view.item.id)}{@render row(view)}{/each}
    </ul>
  </section>
{/if}

{#if moved.length}
  <section class="mt-6">
    <h2 class="heading mb-2">Carried forward</h2>
    <ul class="panel divide-y divide-line">
      {#each moved as view (view.item.id)}{@render row(view, `Now on the ${carriedTo(view, year!)} list`)}{/each}
    </ul>
  </section>
{/if}

{#if cancelled.length}
  <details class="mt-6">
    <summary class="heading min-h-11 content-center">Cancelled ({cancelled.length})</summary>
    <ul class="panel mt-2 divide-y divide-line">
      {#each cancelled as view (view.item.id)}{@render row(view)}{/each}
    </ul>
  </details>
{/if}

{#if editingView}
  {#key editingView.item.id}<WishSheet view={editingView} {years} onclose={(id) => editing === id && (editing = null)} />{/key}
{/if}
