<script lang="ts">
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Plus from '@lucide/svelte/icons/plus';
  import { untrack } from 'svelte';
  import EventSheet from '../components/EventSheet.svelte';
  import FastSheet from '../components/FastSheet.svelte';
  import MonthStartSheet from '../components/MonthStartSheet.svelte';
  import { addDays, formatDate, relativeDay, weekDates, weekStart, WEEKDAYS } from '../lib/dates';
  import { formatHijri, HIJRI_MONTHS, HIJRI_SHORT, SOURCE_LABELS, type HijriMonth } from '../lib/hijri';
  import { FAST_TYPES, isFastingForbidden, suggestedFasts } from '../lib/observances';
  import { store } from '../lib/store.svelte';
  import type { CalendarEvent, DateKey, FastingRecord } from '../lib/types';
  import { attempt, keepStorage, ui } from '../lib/ui.svelte';

  let { initial }: { initial?: DateKey } = $props();

  let selected = $state(untrack(() => initial) ?? store.today);
  let view = $state(untrack(() => selected).slice(0, 7));
  let sheet = $state.raw<
    { kind: 'fast' } | { kind: 'event'; event?: CalendarEvent } | { kind: 'month'; month: HijriMonth } | null
  >(null);
  let historyLimit = $state(10);

  const days = $derived.by(() => {
    const list: DateKey[] = [];
    for (let d = weekStart(`${view}-01`); d.slice(0, 7) <= view; d = addDays(d, 7)) list.push(...weekDates(d));
    return list.map((date) => ({
      date,
      inMonth: date.startsWith(view),
      hijri: store.hijri.on(date),
      events: store.eventsOn(date),
      fast: store.fast(date),
    }));
  });
  /** Hijri months that begin within the month shown. */
  const starts = $derived(days.flatMap((d) => (d.inMonth && d.hijri?.day === 1 ? store.hijri.month(d.hijri.key)! : [])));
  const hijriTitle = $derived.by(() => {
    const months = new Map(days.flatMap((d) => (d.inMonth && d.hijri ? [[d.hijri.key, d.hijri] as const] : [])));
    const list = [...months.values()];
    return list
      .map((m, i) => HIJRI_MONTHS[m.month - 1] + (list[i + 1]?.year === m.year ? '' : ` ${m.year}`))
      .join(' – ');
  });

  const hijri = $derived(store.hijri.on(selected));
  const events = $derived(store.eventsOn(selected));
  const fast = $derived(store.fast(selected));
  const suggestions = $derived(suggestedFasts(selected, hijri));
  const forbidden = $derived(isFastingForbidden(hijri));
  const future = $derived(selected > store.today);
  const syawalDone = $derived(
    hijri?.month === 10
      ? store.fasts.filter(
          (f) => f.type === 'syawal' && f.status === 'completed' && store.hijri.on(f.date)?.key === hijri.key,
        ).length
      : 0,
  );

  const upcoming = $derived.by(() => {
    const list: { date: DateKey; title: string }[] = [];
    let before: string[] = [];
    for (let i = 0, date = store.today; i < 366 && list.length < 8; i++, date = addDays(date, 1)) {
      const titles = store.eventsOn(date).map((e) => e.title);
      // Several days in a row, such as Ayyamul Bidh, are listed once.
      for (const title of titles) if (!before.includes(title)) list.push({ date, title });
      before = titles;
    }
    return list;
  });

  const year = $derived(view.slice(0, 4));
  const yearFasts = $derived(store.fasts.filter((f) => f.date.startsWith(year)));
  const fastName = (f: FastingRecord) => f.label || FAST_TYPES[f.type];
  const totals = $derived.by(() => {
    const counts = new Map<string, number>();
    for (const f of yearFasts) if (f.status === 'completed') counts.set(fastName(f), (counts.get(fastName(f)) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]);
  });

  function turn(by: number) {
    const [y, m] = view.split('-').map(Number);
    const first = new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 10);
    // Keep the details below in step with the month shown.
    select(first.slice(0, 7) === store.today.slice(0, 7) ? store.today : first);
  }
  function select(date: DateKey) {
    selected = date;
    view = date.slice(0, 7);
  }
  const describe = (d: (typeof days)[number]) =>
    [
      formatDate(d.date, { weekday: 'long', day: 'numeric', month: 'long' }),
      d.hijri ? formatHijri(d.hijri) : '',
      ...d.events.map((e) => e.title),
      d.fast ? (d.fast.status === 'completed' ? 'fasted' : 'fast not completed') : '',
    ]
      .filter(Boolean)
      .join(', ');

  function quickFast() {
    const date = selected;
    const type = suggestions[0];
    return attempt(async () => {
      const saved = await store.saveFast({ date, type, label: '', status: 'completed', note: '' });
      keepStorage();
      ui.say('Fast recorded', [{ label: 'Undo', run: () => attempt(() => store.deleteFast(saved)) }]);
    });
  }
</script>

<header class="flex items-center justify-between gap-2">
  <div class="min-w-0">
    <h1 class="text-2xl font-semibold tracking-tight">{formatDate(`${view}-01`, { month: 'long', year: 'numeric' })}</h1>
    <p class="text-muted">{hijriTitle}</p>
  </div>
  <div class="flex shrink-0 items-center">
    {#if view !== store.today.slice(0, 7) || selected !== store.today}
      <button class="btn-text" onclick={() => select(store.today)}>Today</button>
    {/if}
    <button class="btn-icon" aria-label="Previous month" onclick={() => turn(-1)}><ChevronLeft size={20} aria-hidden="true" /></button>
    <button class="btn-icon -mr-2" aria-label="Next month" onclick={() => turn(1)}><ChevronRight size={20} aria-hidden="true" /></button>
  </div>
</header>

<div class="mt-4 grid grid-cols-7 text-center text-xs text-muted" aria-hidden="true">
  {#each WEEKDAYS as day (day)}<span class="py-1">{day}</span>{/each}
</div>
<div class="grid grid-cols-7 gap-1">
  {#each days as day (day.date)}
    <button
      class={[
        'flex h-14 flex-col items-center justify-center rounded-lg border tabular-nums hover:border-field',
        day.fast?.status === 'completed' ? 'bg-[color-mix(in_oklab,var(--accent)_22%,var(--surface))]' : day.inMonth && 'bg-surface',
        selected === day.date ? 'border-2 border-ink' : day.inMonth ? 'border-line' : 'border-transparent',
        !day.inMonth && 'text-muted',
      ]}
      aria-label={describe(day)}
      aria-pressed={selected === day.date}
      onclick={() => select(day.date)}
    >
      <span class={['text-[15px] leading-5', day.date === store.today ? 'font-bold text-accent underline underline-offset-3' : 'font-medium']}
        >{Number(day.date.slice(8))}</span
      >
      <span class="text-xs leading-4 text-muted">
        {#if day.hijri}{day.hijri.day === 1 ? `${HIJRI_SHORT[day.hijri.month - 1]} 1` : day.hijri.day}{/if}
      </span>
      <span class={['size-1.5 rounded-full', day.events.length && 'bg-warn']}></span>
    </button>
  {/each}
</div>
<p class="mt-2 flex flex-wrap gap-x-4 text-xs text-muted">
  <span class="flex items-center gap-1.5"><span class="size-1.5 rounded-full bg-warn"></span>Event</span>
  <span class="flex items-center gap-1.5"
    ><span class="size-3 rounded-[3px] bg-[color-mix(in_oklab,var(--accent)_22%,var(--surface))]"></span>Fasted</span
  >
</p>

<section class="panel mt-5 px-4 py-3" aria-label="Selected day">
  <h2 class="font-semibold">{relativeDay(selected, store.today)}</h2>
  {#if hijri}
    <p class="text-sm text-muted">{formatHijri(hijri)} · {SOURCE_LABELS[hijri.source]}</p>
  {:else}
    <p class="text-sm text-muted">No Islamic date this far ahead</p>
  {/if}

  {#if events.length}
    <ul class="mt-2">
      {#each events as event, i (i)}
        <li class="flex min-h-9 items-center justify-between gap-3">
          <span class="min-w-0 break-words"
            >{event.title}{#if event.own?.note}<span class="block text-sm whitespace-pre-line text-muted">{event.own.note}</span>{/if}</span
          >
          {#if event.own}
            <button class="btn-text" aria-label={`Edit ${event.title}`} onclick={() => (sheet = { kind: 'event', event: event.own })}>Edit</button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  <div class="mt-3 border-t border-line pt-3">
    {#if fast}
      <div class="flex items-center justify-between gap-3">
        <span class="min-w-0">
          <span class="font-medium">{fastName(fast)}</span>
          <span class="text-muted">{fast.status === 'completed' ? 'fast completed' : 'fast not completed'}</span>
          {#if fast.note}<span class="block text-sm break-words whitespace-pre-line text-muted">{fast.note}</span>{/if}
        </span>
        <button class="btn-text" aria-label="Edit fast" onclick={() => (sheet = { kind: 'fast' })}>Edit</button>
      </div>
    {:else}
      {#if forbidden}
        <p class="text-[15px] text-muted">Fasting isn’t permitted on this day.</p>
      {:else if suggestions.length}
        <p class="text-[15px]">
          Suggested fast: <span class="font-medium">{suggestions.map((t) => FAST_TYPES[t]).join(', ')}</span>
          {#if suggestions.includes('syawal')}<span class="text-muted">({syawalDone} of 6 recorded)</span>{/if}
        </p>
      {/if}
      {#if !future}
        <div class="mt-2 flex flex-wrap gap-2">
          {#if suggestions.length}<button class="btn btn-primary" onclick={quickFast}>I fasted</button>{/if}
          <button class="btn" onclick={() => (sheet = { kind: 'fast' })}
            >{suggestions.length ? 'More options' : 'Record a fast'}</button
          >
        </div>
      {:else if !suggestions.length && !forbidden}
        <p class="text-[15px] text-muted">No suggested fast</p>
      {/if}
    {/if}
  </div>
  <button class="btn-text mt-1 -ml-2" onclick={() => (sheet = { kind: 'event' })}><Plus size={18} aria-hidden="true" />Add event</button>
</section>

{#if starts.length}
  <section class="mt-8">
    <h2 class="heading mb-2">Start of the Islamic month</h2>
    <ul class="panel divide-y divide-line">
      {#each starts as month (month.key)}
        <li class="flex items-center justify-between gap-3 py-2 pr-2 pl-4">
          <span>
            <span class="block font-medium">1 {HIJRI_MONTHS[month.month - 1]} {month.year}</span>
            <span class="block text-sm text-muted"
              >{formatDate(month.start, { weekday: 'short', day: 'numeric', month: 'long' })} · {SOURCE_LABELS[month.source]}</span
            >
          </span>
          <button
            class="btn-text"
            aria-label={`Confirm or change 1 ${HIJRI_MONTHS[month.month - 1]}`}
            onclick={() => (sheet = { kind: 'month', month })}>Change</button
          >
        </li>
      {/each}
    </ul>
    <p class="mt-2 text-sm text-muted">
      Ramadan, Syawal and Zulhijjah are settled by official announcement. If one differs from this calendar, change it here.
    </p>
  </section>
{/if}

<section class="mt-8">
  <h2 class="heading mb-2">Coming up</h2>
  <ul class="panel divide-y divide-line">
    {#each upcoming as item (item.date + item.title)}
      <li>
        <button
          class="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2 text-left"
          onclick={() => {
            select(item.date);
            scrollTo({ top: 0 });
          }}
        >
          <span class="min-w-0 font-medium break-words">{item.title}</span>
          <span class="shrink-0 text-sm text-muted">
            {item.date === store.today
              ? 'Today'
              : formatDate(item.date, {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                  ...(item.date.slice(0, 4) === store.today.slice(0, 4) ? {} : { year: 'numeric' }),
                })}{store.hijri.on(item.date)?.source === 'estimated' ? ' (estimated)' : ''}
          </span>
        </button>
      </li>
    {/each}
  </ul>
</section>

{#if yearFasts.length}
  <section class="mt-8">
    <h2 class="heading">Fasting in {year}</h2>
    <p class="mt-1 mb-2 text-muted">
      {totals.length ? totals.map(([name, n]) => `${name} ${n}`).join(' · ') : 'No completed fasts yet'}
    </p>
    <ul class="panel divide-y divide-line">
      {#each yearFasts.slice(0, historyLimit) as f (f.id)}
        <li>
          <button
            class="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2 text-left"
            onclick={() => {
              select(f.date);
              sheet = { kind: 'fast' };
            }}
          >
            <span class="min-w-0 break-words"
              >{fastName(f)}{#if f.status === 'broken'}<span class="text-muted">, not completed</span>{/if}</span
            >
            <span class="shrink-0 text-sm text-muted">{formatDate(f.date, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
          </button>
        </li>
      {/each}
    </ul>
    {#if yearFasts.length > historyLimit}
      <button class="btn-text mt-1 -ml-2" onclick={() => (historyLimit += 40)}>Show more</button>
    {/if}
  </section>
{/if}

{#if sheet?.kind === 'fast'}
  <FastSheet date={selected} suggested={suggestions[0]} onclose={() => (sheet = null)} />
{:else if sheet?.kind === 'event'}
  <EventSheet date={selected} event={sheet.event} onclose={() => (sheet = null)} />
{:else if sheet?.kind === 'month'}
  <MonthStartSheet month={sheet.month} onclose={() => (sheet = null)} />
{/if}
