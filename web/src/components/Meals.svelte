<script lang="ts">
  import Plus from '@lucide/svelte/icons/plus';
  import { timeKey } from '../lib/dates';
  import { MAX_CALORIES, totalCalories } from '../lib/meals';
  import { formatNumber } from '../lib/measures';
  import { store } from '../lib/store.svelte';
  import type { DateKey, Meal } from '../lib/types';
  import { attempt, attemptOnce, keepStorage, ui } from '../lib/ui.svelte';
  import MealSheet from './MealSheet.svelte';

  // Mounted fresh for each date.
  let { date }: { date: DateKey } = $props();

  let text = $state('');
  let calories = $state<number | null>(null);
  let editing = $state.raw<Meal | null>(null);
  const meals = $derived(store.mealsOn(date));
  const total = $derived(totalCalories(meals));

  function add(what: string, kcal: number | null) {
    if (!what.trim()) return;
    return attemptOnce('meal', async () => {
      // On past days the time isn't known, and isn't worth asking for.
      const time = date === store.today ? timeKey(new Date()) : null;
      const meal = await store.saveMeal({ date, time, text: what, calories: kcal });
      if (what === text) {
        text = '';
        calories = null;
      }
      keepStorage();
      ui.say(`${meal.text} added`, [{ label: 'Undo', run: () => attempt(() => store.deleteMeal(meal)) }]);
    });
  }
</script>

<section class="mt-8">
  <div class="mb-2 flex items-baseline justify-between gap-3">
    <h2 class="heading">Meals</h2>
    {#if total !== null || store.calorieTarget}
      <p class="text-sm text-muted tabular-nums">
        <span class="font-medium text-ink">{formatNumber(total ?? 0)}</span>
        {store.calorieTarget ? `of ${formatNumber(store.calorieTarget)} kcal` : 'kcal'}
      </p>
    {/if}
  </div>
  {#if meals.length}
    <ul class="panel mb-3 divide-y divide-line">
      {#each meals as meal (meal.id)}
        <li>
          <button class="flex min-h-11 w-full items-baseline gap-3 px-4 py-2.5 text-left" onclick={() => (editing = meal)}>
            <span class="min-w-0 flex-1 break-words">{meal.text}</span>
            {#if meal.calories != null}<span class="shrink-0 text-sm text-muted tabular-nums">{formatNumber(meal.calories)} kcal</span>{/if}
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
      add(text, calories ?? null);
    }}
  >
    <label class="min-w-0 flex-1">
      <span class="sr-only">What did you eat?</span>
      <input class="input" maxlength="200" autocomplete="off" enterkeyhint="done" placeholder="What did you eat?" bind:value={text} />
    </label>
    <label class="w-20 shrink-0">
      <span class="sr-only">Calories (optional)</span>
      <input class="input px-2.5" type="number" min="0" max={MAX_CALORIES} step="1" inputmode="numeric" autocomplete="off" placeholder="kcal" bind:value={calories} />
    </label>
    <button class="btn disabled:opacity-50" disabled={!text.trim()}>Add</button>
  </form>
  {#if store.frequentMeals.length}
    <div class="mt-2 flex flex-wrap gap-2" role="group" aria-label="Add again">
      {#each store.frequentMeals as meal (meal.text)}
        <button class="chip max-w-full" onclick={() => add(meal.text, meal.calories)}>
          <Plus size={16} class="shrink-0 text-accent" aria-hidden="true" /><span class="truncate">{meal.text}</span>
        </button>
      {/each}
    </div>
  {/if}
</section>

{#if editing}
  <MealSheet meal={editing} onclose={() => (editing = null)} />
{/if}
