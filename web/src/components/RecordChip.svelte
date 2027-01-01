<script lang="ts">
  import { nameOn } from '../lib/names';
  import { timeKey } from '../lib/dates';
  import { formatValue } from '../lib/measures';
  import { store } from '../lib/store.svelte';
  import type { Activity, ActivityRecord } from '../lib/types';
  import { ui } from '../lib/ui.svelte';

  let { activity, record }: { activity: Activity; record: ActivityRecord } = $props();

  const parts = $derived([
    ...record.values.map(formatValue),
    ...record.tagIds.flatMap((id) => store.tag(id)?.label ?? []),
    ...(record.note ? [record.note] : []),
  ]);
  const text = $derived(parts.length ? parts.join(' · ') : timeKey(new Date(record.at)));
</script>

<button
  class="block min-h-8 max-w-full truncate rounded-md border border-line bg-bg px-2.5 text-sm hover:border-field"
  aria-label={`Edit ${nameOn(activity, record.date, record.tagIds)} record: ${text}`}
  onclick={() => ui.open(activity, record.date, record)}>{text}</button
>
