<script lang="ts">
  import Check from '@lucide/svelte/icons/check';
  import { goalHeadline, goalTiming, yearSummary } from '../lib/goals';
  import { store, type GoalView } from '../lib/store.svelte';
  import ProgressBar from './ProgressBar.svelte';

  let { view, year }: { view: GoalView; year?: string } = $props();

  const { goal, progress } = $derived(view);
  const [now, target] = $derived(goalHeadline(goal, progress));
</script>

<li>
  <a href={`#/goals/${goal.id}`} class="block px-4 py-3">
    <span class="flex items-baseline justify-between gap-3">
      <span class="min-w-0 font-medium break-words">{goal.title}</span>
      <span class="flex shrink-0 items-center gap-1 text-sm text-muted">
        {#if progress.achievedOn}<Check size={15} strokeWidth={3} class="text-accent" aria-hidden="true" />{/if}
        {goalTiming(goal, progress, store.today)}
      </span>
    </span>
    <span class="mt-0.5 block text-sm text-muted tabular-nums">
      {#if year}{year}: {yearSummary(goal, progress, year)}{:else}<span class="font-medium text-ink">{now}</span> {target}{/if}
    </span>
    {#if progress.percent !== null && !year}<ProgressBar percent={progress.percent} />{/if}
  </a>
</li>
