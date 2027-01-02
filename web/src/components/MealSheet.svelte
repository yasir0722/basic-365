<script lang="ts">
  import { untrack } from 'svelte';
  import { MAX_CALORIES } from '../lib/meals';
  import { store } from '../lib/store.svelte';
  import type { Meal } from '../lib/types';
  import { attempt, ui } from '../lib/ui.svelte';
  import Sheet from './Sheet.svelte';

  let { meal: given, onclose }: { meal: Meal; onclose: () => void } = $props();

  // Mounted fresh each time it opens.
  const meal = untrack(() => given);
  let text = $state(meal.text);
  let time = $state(meal.time ?? '');
  let calories = $state<number | null>(meal.calories ?? null);
  let caloriesField: HTMLInputElement;
  let error = $state('');

  async function save(e: SubmitEvent, close: () => void) {
    e.preventDefault();
    if (!text.trim()) {
      error = 'Write what you ate.';
      return;
    }
    // The browser also catches letters and decimals, which would read as empty.
    if (!caloriesField.validity.valid) {
      error = `Calories must be a whole number up to ${MAX_CALORIES.toLocaleString('en-GB')}.`;
      return;
    }
    if (await attempt(() => store.saveMeal({ date: meal.date, time: time || null, text, calories: calories ?? null }, meal))) {
      close();
      ui.say('Changes saved');
    }
  }
  function remove(close: () => void) {
    close();
    attempt(async () => {
      await store.deleteMeal(meal);
      ui.say(`${meal.text} removed`, [{ label: 'Undo', run: () => attempt(() => store.restoreMeal(meal)) }]);
    });
  }
</script>

<Sheet title="Edit meal" {onclose}>
  {#snippet children(close)}
    <form class="space-y-4" onsubmit={(e) => save(e, close)} oninput={() => (error = '')} novalidate>
      <label class="block">
        <span class="label">What you ate</span>
        <input class="input" maxlength="200" autocomplete="off" bind:value={text} />
      </label>
      <div class="grid grid-cols-2 gap-3">
        <label class="block">
          <span class="label">Time (optional)</span>
          <input class="input" type="time" bind:value={time} />
        </label>
        <label class="block">
          <span class="label">Calories (optional)</span>
          <input
            class="input" type="number" min="0" max={MAX_CALORIES} step="1" inputmode="numeric" autocomplete="off" placeholder="kcal"
            bind:value={calories} bind:this={caloriesField}
          />
        </label>
      </div>
      <p role="alert" class="text-sm font-medium text-danger empty:hidden">{error}</p>
      <button class="btn btn-primary w-full">Save changes</button>
      <button type="button" class="btn-text text-danger" onclick={() => remove(close)}>Delete meal</button>
    </form>
  {/snippet}
</Sheet>
