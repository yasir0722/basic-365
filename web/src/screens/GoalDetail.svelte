<script lang="ts">
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import Plus from '@lucide/svelte/icons/plus';
  import X from '@lucide/svelte/icons/x';
  import GoalChart from '../components/GoalChart.svelte';
  import ProgressBar from '../components/ProgressBar.svelte';
  import { formatDate } from '../lib/dates';
  import { goalAmount, goalHeadline, goalTiming, goalYears, weeksMet, yearSummary } from '../lib/goals';
  import { store, type GoalView } from '../lib/store.svelte';
  import type { DateKey, GoalStep } from '../lib/types';
  import { attempt, attemptOnce, keepStorage, quickRecord, ui, watchGoals } from '../lib/ui.svelte';

  let { view }: { view: GoalView } = $props();

  const { goal, progress, activities, steps } = $derived(view);
  const [now, target] = $derived(goalHeadline(goal, progress));
  const years = $derived(goalYears(goal, store.today));
  const recordable = $derived(progress.state === 'ended' ? [] : activities.filter((a) => !a.archived));
  const hasHistory = $derived(goal.kind === 'habit' ? progress.weeks.length > 1 : progress.series.length > 0);

  let confirm: HTMLDialogElement;
  let stepTitle = $state('');
  let stepDate = $state(store.today);
  let limit = $state(20);

  const day = (key: DateKey) => formatDate(key, { day: 'numeric', month: 'short', year: 'numeric' });
  const history = $derived(
    goal.kind === 'habit'
      ? progress.weeks.map((w) => ({
          when: `Week of ${day(w.start)}`,
          what: `${goalAmount(goal, w.done)}${w.met ? ', met' : ''}`,
        })).reverse()
      : progress.series.map((p) => ({ when: day(p.date), what: goalAmount(goal, p.value) })).reverse(),
  );

  async function addStep(event: SubmitEvent) {
    event.preventDefault();
    if (!stepTitle.trim() || !stepDate || stepDate > store.today) return;
    await attemptOnce('step', async () => {
      const news = watchGoals();
      await store.addStep(goal.id, stepTitle, stepDate);
      ui.say(`${stepTitle.trim()} added${news()}`);
      stepTitle = '';
      stepDate = store.today;
      keepStorage();
    });
  }
  function removeStep(step: GoalStep) {
    return attempt(async () => {
      await store.deleteStep(step);
      ui.say(`${step.title} removed`, [{ label: 'Undo', run: () => attempt(() => store.restoreStep(step)) }]);
    });
  }
  async function remove() {
    const { id, title } = goal;
    confirm.close();
    await attempt(async () => {
      await store.deleteGoal(id);
      ui.say(`${title} deleted`);
      ui.go('/goals', true);
    });
  }
</script>

<a class="btn-text -ml-2" href="#/goals"><ChevronLeft size={18} aria-hidden="true" />Goals</a>
<header class="mt-1 flex items-start justify-between gap-3">
  <h1 class="text-2xl font-semibold tracking-tight break-words">{goal.title}</h1>
  <a class="btn shrink-0" href={`#/goals/${goal.id}/edit`}>Edit</a>
</header>

<p class="mt-4 flex flex-wrap items-baseline gap-x-2 tabular-nums">
  <span class="text-3xl font-semibold tracking-tight">{now}</span>
  <span class="text-muted">{target}</span>
  {#if progress.percent !== null}<span class="ml-auto text-muted">{Math.floor(progress.percent)}%</span>{/if}
</p>
{#if progress.percent !== null}<ProgressBar percent={progress.percent} />{/if}
<p class="mt-2 text-sm text-muted">
  {goalTiming(goal, progress, store.today)}
  {#if goal.kind === 'habit' && goal.endsOn && progress.state === 'active'}· {weeksMet(progress.weeks)}{/if}
  {#if goal.kind === 'latest' && goal.baseline !== null}· started from {goalAmount(goal, goal.baseline)}{/if}
</p>

{#if goal.kind === 'milestone'}
  <section class="mt-8">
    <h2 class="heading mb-2">Completed</h2>
    <form class="flex flex-wrap items-end gap-2" onsubmit={addStep}>
      <label class="min-w-40 flex-1">
        <span class="sr-only">What did you complete?</span>
        <input class="input" maxlength="120" placeholder="What did you complete?" bind:value={stepTitle} />
      </label>
      <label>
        <span class="sr-only">Completed on</span>
        <input class="input w-auto" type="date" max={store.today} bind:value={stepDate} />
      </label>
      <button class="btn btn-primary disabled:opacity-50" disabled={!stepTitle.trim()}>Add</button>
    </form>
    {#if steps.length}
      <ul class="panel mt-3 divide-y divide-line">
        {#each [...steps].reverse() as step (step.id)}
          <li class="flex items-center gap-2 py-1 pr-1 pl-4">
            <span class="min-w-0 flex-1 break-words">{step.title}</span>
            <span class="shrink-0 text-sm text-muted">{day(step.date)}</span>
            <button class="btn-icon" aria-label={`Remove ${step.title}`} onclick={() => removeStep(step)}
              ><X size={18} aria-hidden="true" /></button
            >
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

{#if hasHistory}
  <section class="mt-8">
    <h2 class="heading mb-2">{goal.kind === 'habit' ? 'Sessions each week' : 'Over time'}</h2>
    <div class="panel p-3"><GoalChart {goal} {progress} /></div>
    <details class="mt-1">
      <summary class="btn-text -ml-2 list-none [&::-webkit-details-marker]:hidden">Show as a list</summary>
      <table class="w-full text-[15px] tabular-nums">
        <thead class="sr-only"><tr><th>Date</th><th>Progress</th></tr></thead>
        <tbody>
          {#each history.slice(0, limit) as row, i (i)}
            <tr class="border-b border-line"><td class="py-2">{row.when}</td><td class="py-2 text-right">{row.what}</td></tr>
          {/each}
        </tbody>
      </table>
      {#if history.length > limit}<button class="btn-text -ml-2" onclick={() => (limit += 100)}>Show more</button>{/if}
    </details>
  </section>
{/if}

{#if years.length > 1}
  <section class="mt-8">
    <h2 class="heading mb-2">By year</h2>
    <dl class="panel divide-y divide-line tabular-nums">
      {#each years as year (year)}
        <div class="flex justify-between gap-3 px-4 py-3">
          <dt class="font-medium">{year}</dt>
          <dd class="text-muted">{yearSummary(goal, progress, year)}</dd>
        </div>
      {/each}
    </dl>
  </section>
{/if}

{#if activities.length}
  <section class="mt-8">
    <h2 class="heading mb-2">Activities that count</h2>
    <ul class="panel divide-y divide-line">
      {#each activities as activity (activity.id)}
        <li class="flex items-center gap-2 py-1 pr-1 pl-4">
          <a class="flex min-h-11 min-w-0 flex-1 items-center font-medium break-words hover:underline" href={`#/activities/${activity.id}`}
            >{activity.name}</a
          >
          {#if recordable.includes(activity)}
            <button class="btn-text" aria-label={`Record ${activity.name}`} onclick={() => quickRecord(activity, store.today)}
              ><Plus size={18} aria-hidden="true" />Record</button
            >
          {/if}
        </li>
      {/each}
    </ul>
  </section>
{:else if goal.kind !== 'milestone'}
  <p class="mt-8 text-muted">
    No activity counts towards this goal any more. <a class="font-medium text-accent underline" href={`#/goals/${goal.id}/edit`}>Choose one</a>
  </p>
{/if}

<button class="btn-text mt-10 -ml-2 text-danger" onclick={() => confirm.showModal()}>Delete goal</button>

<dialog bind:this={confirm} class="sheet" aria-labelledby="delete-goal">
  <h2 id="delete-goal" class="text-xl font-semibold">Delete {goal.title}?</h2>
  <p class="mt-2 text-muted">
    {steps.length ? 'Its completed items will be deleted too.' : 'Your activities and their records stay.'} This can’t be undone.
  </p>
  <div class="mt-5 flex justify-end gap-3">
    <button class="btn" onclick={() => confirm.close()}>Cancel</button>
    <button class="btn border-danger text-danger" onclick={remove}>Delete goal</button>
  </div>
</dialog>
