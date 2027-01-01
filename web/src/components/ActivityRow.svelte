<script lang="ts">
  import Check from '@lucide/svelte/icons/check';
  import Minus from '@lucide/svelte/icons/minus';
  import Plus from '@lucide/svelte/icons/plus';
  import { describeMeasures } from '../lib/measures';
  import { nameOn } from '../lib/names';
  import { store } from '../lib/store.svelte';
  import type { Activity, ActivityRecord, DateKey, OccurrenceStatus } from '../lib/types';
  import { quickRecord, removeWithUndo, ui } from '../lib/ui.svelte';
  import RecordChip from './RecordChip.svelte';

  interface Props {
    activity: Activity;
    date: DateKey;
    records: ActivityRecord[];
    /** Left out for weekly and unscheduled activities, which add instead of tick. */
    status?: OccurrenceStatus;
    detail?: string;
  }
  let { activity, date, records, status, detail }: Props = $props();

  const name = $derived(nameOn(activity, date, records.flatMap((r) => r.tagIds)));
  const future = $derived(date > store.today);
  const done = $derived(status === 'completed');
  const settled = $derived(status === 'missed' || status === 'skipped');
  // A bare tick has nothing to show beyond the tick itself.
  const shown = $derived(
    records.filter((r) => !status || records.length > 1 || r.values.length || r.tagIds.length || r.note),
  );

  const LABELS: Partial<Record<OccurrenceStatus, string>> = {
    overdue: 'Overdue',
    missed: 'Missed',
    skipped: 'Skipped',
  };

  function toggle() {
    if (!done) return quickRecord(activity, date);
    if (records.length === 1 && shown.length === 0) return removeWithUndo(records[0], name);
    ui.open(activity, date, records.at(-1));
  }
</script>

<li class="flex items-start gap-1 py-1.5 pr-3 pl-1.5">
  <button
    class="group grid size-11 shrink-0 place-items-center rounded-full"
    disabled={future}
    aria-pressed={status ? done : undefined}
    aria-label={status ? `${name} completed` : `Record ${name}`}
    onclick={toggle}
  >
    <span
      class="grid size-7 place-items-center rounded-full border-2 transition-colors {done
        ? 'border-accent bg-accent text-on-accent'
        : status
          ? 'border-field text-muted group-enabled:group-hover:border-accent'
          : 'border-transparent text-accent group-enabled:group-hover:border-accent'} group-disabled:opacity-50"
    >
      {#if done}<Check size={17} strokeWidth={3} aria-hidden="true" />
      {:else if settled}<Minus size={16} aria-hidden="true" />
      {:else if !status}<Plus size={20} aria-hidden="true" />{/if}
    </span>
  </button>
  <div class="min-w-0 flex-1">
    <button
      class="flex min-h-11 w-full items-center gap-3 text-left"
      disabled={future}
      onclick={() => ui.open(activity, date, done && !activity.measures.length ? records.at(-1) : undefined)}
    >
      <span class="min-w-0 flex-1">
        <span class={['block font-medium break-words', settled && 'text-muted']}>{name}</span>
        {#if activity.measures.length && records.length === 0}
          <span class="block text-sm text-muted">{describeMeasures(activity.measures)}</span>
        {/if}
      </span>
      <span class="shrink-0 text-right text-sm text-muted tabular-nums">
        {#if status && LABELS[status]}
          <span class={{ 'font-medium text-warn': status === 'overdue' }}
            >{LABELS[status]}</span
          >{#if detail}&ensp;{/if}
        {/if}
        {detail}
      </span>
    </button>
    {#if shown.length}
      <ul class="flex flex-wrap gap-1.5 pb-1.5">
        {#each shown as record (record.id)}
          <li class="max-w-full"><RecordChip {activity} {record} /></li>
        {/each}
      </ul>
    {/if}
  </div>
</li>
