<script lang="ts">
  import Plus from '@lucide/svelte/icons/plus';
  import GoalRow from '../components/GoalRow.svelte';
  import PlanTabs from '../components/PlanTabs.svelte';
  import { goalYears, type GoalState } from '../lib/goals';
  import { store } from '../lib/store.svelte';

  let year = $state('');
  const years = $derived([...new Set(store.goals.flatMap((v) => goalYears(v.goal, store.today)))].sort().reverse());
  const shown = $derived(
    year ? store.goals.filter((v) => goalYears(v.goal, store.today).includes(year)) : store.goals,
  );
  const sections: { title: string; states: GoalState[] }[] = [
    { title: 'In progress', states: ['active'] },
    { title: 'Not started', states: ['upcoming'] },
    { title: 'Reached', states: ['achieved'] },
    { title: 'Ended', states: ['ended'] },
  ];
</script>

<header class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
  <PlanTabs current="Goals" />
  <a class="btn btn-primary" href="#/goals/new"><Plus size={18} aria-hidden="true" />New goal</a>
</header>

{#if store.goals.length === 0}
  <p class="mt-6 text-muted">
    A goal gives your activities something to add up to, such as swimming 20 km this year or exercising three
    times a week. Progress comes from what you already record.
  </p>
{:else if years.length > 1}
  <label class="mt-5 flex items-center gap-3">
    <span class="text-sm font-medium">Show</span>
    <select class="input w-auto" bind:value={year}>
      <option value="">Overall progress</option>
      {#each years as y (y)}<option value={y}>{y} only</option>{/each}
    </select>
  </label>
{/if}

{#each sections as section (section.title)}
  {const views = $derived(shown.filter((v) => section.states.includes(v.progress.state)))}
  {#if views.length}
    <section class="mt-6">
      <h2 class="heading mb-2">{section.title}</h2>
      <ul class="panel divide-y divide-line">
        {#each views as view (view.goal.id)}<GoalRow {view} year={year || undefined} />{/each}
      </ul>
    </section>
  {/if}
{/each}
