<script lang="ts">
  import Plus from '@lucide/svelte/icons/plus';
  import ActivityRow from '../components/ActivityRow.svelte';
  import Heatmap from '../components/Heatmap.svelte';
  import GoalRow from '../components/GoalRow.svelte';
  import DailyReflection from '../components/DailyReflection.svelte';
  import Meals from '../components/Meals.svelte';
  import Overdue from '../components/Overdue.svelte';
  import WeekStrip from '../components/WeekStrip.svelte';
  import { dayNumber, daysInYear, formatDate, relativeDay } from '../lib/dates';
  import { formatHijri } from '../lib/hijri';
  import { FAST_TYPES, suggestedFasts } from '../lib/observances';
  import { nameOn } from '../lib/names';
  import { store } from '../lib/store.svelte';
  import type { DateKey } from '../lib/types';
  import { formatMoney, summarise } from '../lib/wishlist';
  import { quickRecord } from '../lib/ui.svelte';

  let { date }: { date: DateKey } = $props();

  const isToday = $derived(date === store.today);
  const relative = $derived(relativeDay(date, store.today));
  const future = $derived(date > store.today);
  const due = $derived(store.occurrencesOn(date));
  const done = $derived(due.filter((o) => o.status === 'completed').length);
  const weekly = $derived(
    store.weeklyOn(date).filter((w) => !w.activity.archived || w.records.length > 0),
  );
  const extras = $derived(store.extrasOn(date));
  const hijri = $derived(store.hijri.on(date));
  const events = $derived(store.eventsOn(date).map((e) => e.title));
  // Mondays, Thursdays and Syawal come round too often to announce here.
  const fast = $derived(
    store.fast(date) ? undefined : suggestedFasts(date, hijri).find((t) => t !== 'monday-thursday' && t !== 'syawal'),
  );
  const wishes = $derived(summarise(store.wishes, null));
  const goals = $derived(store.goals.filter((v) => v.progress.state === 'active'));
  const anytime = $derived.by(() => {
    const listed = new Set([...due, ...weekly, ...extras].map((o) => o.activity.id));
    return store.activeActivities.filter((a) => !listed.has(a.id));
  });
</script>

<header class="mb-3">
  <div class="flex items-baseline justify-between gap-4">
    <h1 class="text-2xl font-semibold tracking-tight">
      {['Yesterday', 'Tomorrow'].includes(relative) ? relative : formatDate(date, { weekday: 'long' })}
    </h1>
    {#if due.length}
      <p class="shrink-0 text-sm text-muted">
        <span class="text-xl font-semibold text-ink tabular-nums">{done}</span> of {due.length} done
      </p>
    {:else if !isToday}
      <a class="btn-text" href="#/">Today</a>
    {/if}
  </div>
  <!-- Each part stays whole if the line has to wrap. -->
  <p class="flex flex-wrap gap-x-1.5 text-sm text-muted tabular-nums">
    <span>{formatDate(date, { day: 'numeric', month: 'short', year: 'numeric' })} ·</span>
    <span>#{dayNumber(date)} of {daysInYear(date.slice(0, 4))}{hijri ? ' ·' : ''}</span>
    {#if hijri}<span>{formatHijri(hijri)}</span>{/if}
  </p>
  {#if due.length}
    <!-- One segment per activity, so a full day reads as a full bar. -->
    <div class="mt-2.5 flex gap-1" aria-hidden="true">
      {#each due as item (item.activity.id)}
        <span
          class="h-1.5 flex-1 rounded-full transition-colors {item.status === 'completed' ? 'bg-accent' : 'bg-line'}"
        ></span>
      {/each}
    </div>
  {/if}
</header>

<WeekStrip {date} />

{#if events.length || fast}
  <a class="panel mt-4 flex min-h-11 flex-wrap items-center gap-x-2 px-4 py-2 text-[15px]" href={`#/calendar/${date}`}>
    <span class="font-medium">{events.join(', ') || FAST_TYPES[fast!]}</span>
    {#if fast}<span class="text-muted">{fast === 'ramadan' ? 'Record your fast' : 'Fasting suggested'}</span>{/if}
  </a>
{/if}

{#if !isToday && due.length}
  <a class="btn-text mt-2" href="#/">Back to today</a>
{/if}

{#if due.length}
  <section class="mt-4">
    <h2 class="sr-only">Scheduled</h2>
    <ul class="panel divide-y divide-line">
      {#each due as item (item.activity.id)}
        <ActivityRow
          activity={item.activity}
          {date}
          records={item.records}
          status={item.status}
          detail={item.schedule.time ?? ''}
        />
      {/each}
    </ul>
  </section>
{:else if !future}
  <p class="mt-6 text-muted">Nothing is scheduled for this day. You can still record anything below.</p>
{:else}
  <p class="mt-6 text-muted">Nothing is scheduled for this day.</p>
{/if}

{#if !future}
  {#key date}<Meals {date} />{/key}

  {#if weekly.length}
    <section class="mt-8">
      <h2 class="heading mb-2">{isToday ? 'This week' : 'That week'}</h2>
      <ul class="panel divide-y divide-line">
        {#each weekly as item (item.activity.id)}
          <ActivityRow
            activity={item.activity}
            {date}
            records={item.records}
            detail={item.done >= item.target
              ? `${item.done} of ${item.target}, target met`
              : `${item.done} of ${item.target}`}
          />
        {/each}
      </ul>
    </section>
  {/if}

  {#if extras.length || anytime.length}
    <section class="mt-8">
      <h2 class="heading mb-2">Anytime</h2>
      {#if extras.length}
        <ul class="panel mb-3 divide-y divide-line">
          {#each extras as item (item.activity.id)}
            <ActivityRow activity={item.activity} {date} records={item.records} />
          {/each}
        </ul>
      {/if}
      <div class="flex flex-wrap gap-2">
        {#each anytime as activity (activity.id)}
          <button class="chip max-w-full" onclick={() => quickRecord(activity, date)}>
            <Plus size={16} class="shrink-0 text-accent" aria-hidden="true" /><span class="truncate"
              >{nameOn(activity, date)}</span
            >
          </button>
        {/each}
      </div>
    </section>
  {/if}

  {#if isToday}
    <Overdue />
    {#if goals.length}
      <section class="mt-8">
        <h2 class="heading mb-2">Goals</h2>
        <ul class="panel divide-y divide-line">
          {#each goals.slice(0, 5) as view (view.goal.id)}<GoalRow {view} />{/each}
        </ul>
        {#if goals.length > 5}<a class="btn-text -ml-2 mt-1" href="#/goals">All {goals.length} goals</a>{/if}
      </section>
    {/if}
  {/if}

  {#key date}<DailyReflection {date} />{/key}

  {#if isToday}
    <Heatmap />
    {#if wishes.remaining}
      <section class="mt-8">
        <h2 class="heading mb-2">Wishlist</h2>
        <a class="panel flex min-h-12 items-center justify-between gap-3 px-4 py-2" href="#/wishlist">
          <span class="font-medium">{wishes.remaining} still wanted</span>
          {#if wishes.estimated}<span class="text-sm text-muted tabular-nums">about {formatMoney(wishes.estimated)}</span>{/if}
        </a>
      </section>
    {/if}
  {/if}
{/if}
