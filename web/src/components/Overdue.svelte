<script lang="ts">
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import { relativeDay } from '../lib/dates';
  import { store } from '../lib/store.svelte';
  import { attempt, ui } from '../lib/ui.svelte';
  import ActivityRow from './ActivityRow.svelte';

  let limit = $state(7);
  const days = $derived(store.overdue);
  const count = $derived(days.reduce((n, d) => n + d.items.length, 0));

  function resolve(items: { activityId: string; date: string }[], status: 'missed' | 'skipped') {
    attempt(async () => {
      await store.setStatus(items, status);
      ui.say(`${items.length} marked as ${status}`, [
        { label: 'Undo', run: () => attempt(() => store.setStatus(items, null)) },
      ]);
    });
  }
  const keys = (list: typeof days) =>
    list.flatMap((d) => d.items.map((o) => ({ activityId: o.activity.id, date: o.date })));
</script>

{#if count}
  <details class="panel group mt-8">
    <summary class="flex min-h-14 list-none items-center gap-3 px-4 [&::-webkit-details-marker]:hidden">
      <span class="flex-1">
        <span class="heading">Earlier days</span>
        <span class="block text-sm text-muted"
          >{count} {count === 1 ? 'activity' : 'activities'} still open</span
        >
      </span>
      <ChevronDown size={20} class="text-muted transition-transform group-open:rotate-180" aria-hidden="true" />
    </summary>
    <div class="border-t border-line px-4 py-2 text-sm">
      Mark all as
      <button class="btn-text text-sm" onclick={() => resolve(keys(days), 'skipped')}>skipped</button>
      or
      <button class="btn-text text-sm" onclick={() => resolve(keys(days), 'missed')}>missed</button>
    </div>
    {#each days.slice(0, limit) as day (day.date)}
      <section class="border-t border-line pt-2 pb-1">
        <div class="flex items-center justify-between gap-2 px-4">
          <h3 class="text-sm font-semibold">
            <a class="hover:underline" href={`#/day/${day.date}`}>{relativeDay(day.date, store.today)}</a>
          </h3>
          <button class="btn-text text-sm" onclick={() => resolve(keys([day]), 'missed')}>Mark day missed</button>
        </div>
        <ul>
          {#each day.items as item (item.activity.id)}
            <ActivityRow activity={item.activity} date={item.date} records={item.records} status={item.status} />
          {/each}
        </ul>
      </section>
    {/each}
    {#if days.length > limit}
      <div class="border-t border-line px-4">
        <button class="btn-text" onclick={() => (limit += 14)}>Show more days</button>
      </div>
    {/if}
  </details>
{/if}
