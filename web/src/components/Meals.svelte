<script lang="ts">
  import Plus from '@lucide/svelte/icons/plus';
  import { timeKey } from '../lib/dates';
  import { store } from '../lib/store.svelte';
  import type { DateKey, Meal } from '../lib/types';
  import { attempt, attemptOnce, keepStorage, ui } from '../lib/ui.svelte';
  import MealSheet from './MealSheet.svelte';

  // Mounted fresh for each date.
  let { date }: { date: DateKey } = $props();

  let text = $state('');
  let editing = $state.raw<Meal | null>(null);
  const meals = $derived(store.mealsOn(date));

  function add(what: string) {
    if (!what.trim()) return;
    return attemptOnce('meal', async () => {
      // On past days the time isn't known, and isn't worth asking for.
      const time = date === store.today ? timeKey(new Date()) : null;
      const meal = await store.saveMeal({ date, time, text: what });
      if (what === text) text = '';
      keepStorage();
      ui.say(`${meal.text} added`, [{ label: 'Undo', run: () => attempt(() => store.deleteMeal(meal)) }]);
    });
  }
</script>

<section class="mt-8">
  <h2 class="heading mb-2">Meals</h2>
  {#if meals.length}
    <ul class="panel mb-3 divide-y divide-line">
      {#each meals as meal (meal.id)}
        <li>
          <button class="flex min-h-11 w-full items-baseline gap-3 px-4 py-2.5 text-left" onclick={() => (editing = meal)}>
            <span class="min-w-0 flex-1 break-words">{meal.text}</span>
            {#if meal.time}<span class="shrink-0 text-sm text-muted tabular-nums">{meal.time}</span>{/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
  <form
    class="flex gap-2"
    onsubmit={(e) => {
      e.preventDefault();
      add(text);
    }}
  >
    <label class="flex-1">
      <span class="sr-only">What did you eat?</span>
      <input class="input" maxlength="200" autocomplete="off" enterkeyhint="done" placeholder="What did you eat?" bind:value={text} />
    </label>
    <button class="btn disabled:opacity-50" disabled={!text.trim()}>Add</button>
  </form>
  {#if store.frequentMeals.length}
    <div class="mt-2 flex flex-wrap gap-2" role="group" aria-label="Add again">
      {#each store.frequentMeals as meal (meal)}
        <button class="chip max-w-full" onclick={() => add(meal)}>
          <Plus size={16} class="shrink-0 text-accent" aria-hidden="true" /><span class="truncate">{meal}</span>
        </button>
      {/each}
    </div>
  {/if}
</section>

{#if editing}
  <MealSheet meal={editing} onclose={() => (editing = null)} />
{/if}
