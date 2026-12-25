<script lang="ts">
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import { tick, untrack } from 'svelte';
  import { addDays, dayNumber, daysInYear, formatDate } from '../lib/dates';
  import { level, yearGrid } from '../lib/heatmap';
  import { store } from '../lib/store.svelte';
  import type { DateKey } from '../lib/types';
  import DaySummary from './DaySummary.svelte';

  const FILLS = [
    'var(--line)',
    ...[28, 52, 76].map((n) => `color-mix(in oklab, var(--accent) ${n}%, var(--surface))`),
    'var(--accent)',
  ];

  const thisYear = $derived(Number(store.today.slice(0, 4)));
  let picked = $state<number | null>(null);
  const year = $derived(picked ?? thisYear);
  let category = $state('');
  let selected = $state<DateKey | null>(null);
  let scroller = $state<HTMLElement>();
  let width = $state(0);

  const weeks = $derived(
    yearGrid(year).map((week) =>
      week.map((date) =>
        date ? { date, completion: date > store.today ? null : store.dayCompletion(date, category) } : null,
      ),
    ),
  );
  // The whole year fits on wide screens. Narrow ones keep cells big enough to tap, and scroll.
  const gap = $derived(width >= 560 ? 2 : 3);
  const cell = $derived(width >= 560 ? Math.min(14, (width - 4 - gap * (weeks.length - 1)) / weeks.length) : 14);

  // A month is labelled above the first column that starts in it.
  const months = $derived(
    weeks.map((week) => {
      const first = week.find((d) => d?.date.endsWith('-01'));
      return first ? formatDate(first.date, { month: 'short' }) : '';
    }),
  );
  const summary = $derived.by(() => {
    let days = 0;
    let full = 0;
    for (const day of weeks.flat()) {
      if (!day?.completion) continue;
      days++;
      if (day.completion.done === day.completion.total) full++;
    }
    return days ? `${full} of ${days} scheduled ${days === 1 ? 'day' : 'days'} fully completed` : 'Nothing was scheduled';
  });
  const categories = $derived(
    store.categories.filter((c) => store.activities.some((a) => a.categoryId === c.id)),
  );
  const focusable = $derived(
    selected?.startsWith(`${year}-`) ? selected : year === thisYear ? store.today : `${year}-01-01`,
  );

  // Start at today on narrow screens, where the year is wider than the page.
  $effect(() => {
    if (!scroller || !width) return;
    const column = year === thisYear ? untrack(() => weeks.findIndex((w) => w.some((d) => d?.date === store.today))) : 0;
    scroller.scrollLeft = (column + 3) * (cell + gap) - scroller.clientWidth;
  });

  function describe(day: { date: DateKey; completion: { done: number; total: number } | null }) {
    const when = `#${dayNumber(day.date)}, ${formatDate(day.date, { weekday: 'short', day: 'numeric', month: 'long' })}`;
    if (!day.completion) return `${when}, nothing scheduled`;
    const { done, total } = day.completion;
    return `${when}, ${done} of ${total} completed (${Math.floor((done / total) * 100)}%)`;
  }

  async function onkeydown(event: KeyboardEvent) {
    const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = addDays(focusable, step);
    if (!next.startsWith(`${year}-`) || next > store.today) return;
    selected = next;
    await tick();
    scroller?.querySelector<HTMLElement>(`[data-date="${next}"]`)?.focus();
  }

  function turn(by: number) {
    picked = year + by;
    selected = null;
  }
</script>

<section class="mt-8">
  <div class="flex items-center justify-between gap-2">
    <h2 class="heading">{daysInYear(year)} days</h2>
    <div class="flex items-center">
      <button class="btn-icon" aria-label="Previous year" onclick={() => turn(-1)}
        ><ChevronLeft size={20} aria-hidden="true" /></button
      >
      <span class="font-medium tabular-nums" aria-live="polite">{year}</span>
      <button
        class="btn-icon disabled:opacity-30"
        aria-label="Next year"
        disabled={year >= thisYear}
        onclick={() => turn(1)}><ChevronRight size={20} aria-hidden="true" /></button
      >
    </div>
  </div>

  <div class="panel p-3">
    {#if categories.length > 1}
      <label class="mb-3 block">
        <span class="sr-only">Category</span>
        <select class="input w-auto" bind:value={category}>
          <option value="">All categories</option>
          {#each categories as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
        </select>
      </label>
    {/if}

    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div bind:this={scroller} bind:clientWidth={width} class="overflow-x-auto pb-2" role="group" aria-label={`Completion for each day of ${year}`} {onkeydown}>
      <div class="flex w-max p-0.5" style:gap={`${gap}px`}>
        {#each weeks as week, i (i)}
          <div class="flex flex-col" style:gap={`${gap}px`} style:width={`${cell}px`}>
            <span class="h-4 text-xs whitespace-nowrap text-muted" aria-hidden="true">{months[i]}</span>
            {#each week as day, d (d)}
              {#if day && day.date <= store.today}
                <button
                  class={[
                    'block rounded-[3px] aria-pressed:outline-2 aria-pressed:outline-offset-1 aria-pressed:outline-ink',
                    !day.completion && 'border border-line',
                  ]}
                  style:height={`${cell}px`}
                  style:background={day.completion ? FILLS[level(day.completion)] : 'transparent'}
                  data-date={day.date}
                  title={describe(day)}
                  aria-label={describe(day)}
                  aria-pressed={selected === day.date}
                  tabindex={focusable === day.date ? 0 : -1}
                  onclick={() => (selected = selected === day.date ? null : day.date)}
                ></button>
              {:else}
                <span class={['rounded-[3px]', day && 'border border-line opacity-50']} style:height={`${cell}px`}></span>
              {/if}
            {/each}
          </div>
        {/each}
      </div>
      <div class="mt-1 flex justify-between text-xs text-muted tabular-nums" style:width={`${weeks.length * (cell + gap) - gap + 4}px`} aria-hidden="true">
        <span>#1</span>
        <span>#{daysInYear(year)}</span>
      </div>
    </div>

    <div class="mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted">
      <span>{summary}</span>
      <span class="flex items-center gap-1" aria-hidden="true">
        None
        {#each FILLS as fill (fill)}<span class="size-3 rounded-[3px]" style:background={fill}></span>{/each}
        All
      </span>
    </div>
  </div>

  {#if selected}
    {#key selected}<DaySummary date={selected} {category} onclose={() => (selected = null)} />{/key}
  {/if}
</section>
