<script lang="ts">
  import X from '@lucide/svelte/icons/x';
  import { dayNumber, relativeDay } from '../lib/dates';
  import { formatHijri } from '../lib/hijri';
  import { FAST_TYPES } from '../lib/observances';
  import { totalCalories } from '../lib/meals';
  import { formatNumber } from '../lib/measures';
  import { nameOn } from '../lib/names';
  import { store } from '../lib/store.svelte';
  import type { DateKey } from '../lib/types';
  import RecordChip from './RecordChip.svelte';

  let { date, category = '', onclose }: { date: DateKey; category?: string; onclose: () => void } = $props();

  let expanded = $state(false);

  const inCategory = <T extends { activity: { categoryId: string } }>(list: T[]) =>
    list.filter((o) => !category || o.activity.categoryId === category);
  const due = $derived(inCategory(store.occurrencesOn(date)));
  const completion = $derived(store.dayCompletion(date, category));
  // Weekly and unscheduled activities, which don't affect the percentage.
  const others = $derived(
    inCategory([...store.weeklyOn(date).filter((w) => w.records.length), ...store.extrasOn(date)]),
  );
  const hijri = $derived(store.hijri.on(date));
  const events = $derived(store.eventsOn(date));
  const fast = $derived(store.fast(date));
  const meals = $derived(store.mealsOn(date));
  const calories = $derived(totalCalories(meals));
  const reflection = $derived(store.reflection(date));
  const LABELS = { completed: 'Done', missed: 'Missed', skipped: 'Skipped', overdue: 'Overdue', pending: 'Not yet', upcoming: 'Later' };
</script>

<div class="panel mt-3 px-4 py-3">
  <div class="flex items-start justify-between gap-3">
    <div>
      <h3 class="font-semibold">#{dayNumber(date)} · {relativeDay(date, store.today)}</h3>
      <p class="text-sm text-muted">
        {#if hijri}{formatHijri(hijri)} ·{/if}
        {completion ? `${completion.done} of ${completion.total} completed` : 'Nothing scheduled'}
      </p>
    </div>
    <button class="btn-icon -mt-2 -mr-3" aria-label="Close summary" onclick={onclose}><X size={18} aria-hidden="true" /></button>
  </div>

  {#if events.length}<p class="mt-1 text-sm">{events.map((e) => e.title).join(', ')}</p>{/if}

  {#if due.length || others.length}
    <ul class="mt-2 space-y-1.5 text-[15px]">
      {#each due as item (item.activity.id)}
        <li>
          <span class="flex justify-between gap-3">
            <span class="min-w-0 break-words">{nameOn(item.activity, date, item.records.flatMap((r) => r.tagIds))}</span>
            <span class="shrink-0 text-sm text-muted">{LABELS[item.status]}</span>
          </span>
          {#if expanded && item.records.length}
            <span class="mt-1 flex flex-wrap gap-1.5">
              {#each item.records as record (record.id)}<RecordChip activity={item.activity} {record} />{/each}
            </span>
          {/if}
        </li>
      {/each}
      {#each others as item (item.activity.id)}
        <li>
          <span class="flex justify-between gap-3">
            <span class="min-w-0 break-words">{nameOn(item.activity, date, item.records.flatMap((r) => r.tagIds))}</span>
            <span class="shrink-0 text-sm text-muted"
              >{item.records.length} {item.records.length === 1 ? 'record' : 'records'}</span
            >
          </span>
          {#if expanded}
            <span class="mt-1 flex flex-wrap gap-1.5">
              {#each item.records as record (record.id)}<RecordChip activity={item.activity} {record} />{/each}
            </span>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  {#if fast}
    <p class="mt-2 text-[15px]">
      Fasting: {fast.label || FAST_TYPES[fast.type]}{fast.status === 'broken' ? ', not completed' : ''}
    </p>
  {/if}
  {#if meals.length}<p class="mt-2 text-[15px] break-words">Meals: {meals.map((m) => m.text).join(', ')}{calories === null ? '' : ` (${formatNumber(calories)} kcal)`}</p>{/if}
  {#if expanded && reflection}<p class="mt-3 border-t border-line pt-3 text-[15px] break-words whitespace-pre-line">{reflection}</p>{/if}

  <div class="mt-1 -ml-2 flex flex-wrap gap-x-2">
    {#if reflection || others.length || due.some((o) => o.records.length)}
      <button class="btn-text" aria-expanded={expanded} onclick={() => (expanded = !expanded)}
        >{expanded ? 'Hide details' : 'Show records and reflection'}</button
      >
    {/if}
    <a class="btn-text" href={date === store.today ? '#/' : `#/day/${date}`}>Open day</a>
  </div>
</div>
