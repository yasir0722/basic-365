<script lang="ts">
  import { untrack } from 'svelte';
  import { relativeDay } from '../lib/dates';
  import { FAST_TYPES } from '../lib/observances';
  import { store } from '../lib/store.svelte';
  import type { DateKey, FastType } from '../lib/types';
  import { attempt, keepStorage, removeFastWithUndo, ui } from '../lib/ui.svelte';
  import Sheet from './Sheet.svelte';

  let { date, suggested, onclose }: { date: DateKey; suggested?: FastType; onclose: () => void } = $props();

  // Mounted fresh each time it opens.
  const existing = untrack(() => store.fast(date));
  let type = $state<FastType>(existing?.type ?? untrack(() => suggested) ?? 'voluntary');
  let label = $state(existing?.label ?? '');
  let status = $state(existing?.status ?? 'completed');
  let note = $state(existing?.note ?? '');
  let error = $state('');

  async function save(event: SubmitEvent, close: () => void) {
    event.preventDefault();
    if (type === 'other' && !label.trim()) {
      error = 'Give this fast a name.';
      return;
    }
    if (await attempt(() => store.saveFast({ date, type, label, status, note }, existing ?? null))) {
      keepStorage();
      close();
      ui.say(existing ? 'Changes saved' : 'Fast recorded');
    }
  }
</script>

<Sheet title={`${existing ? 'Edit fast' : 'Record a fast'}, ${relativeDay(date, store.today)}`} {onclose}>
  {#snippet children(close)}
    <form class="space-y-4" onsubmit={(e) => save(e, close)} oninput={() => (error = '')} novalidate>
      <label class="block">
        <span class="label">Type</span>
        <select class="input" bind:value={type}>
          {#each Object.entries(FAST_TYPES) as [value, name] (value)}<option {value}>{name}</option>{/each}
        </select>
      </label>
      {#if type === 'other'}
        <label class="block">
          <span class="label">Name</span>
          <input class="input" maxlength="60" bind:value={label} />
        </label>
      {/if}
      <fieldset>
        <legend class="label">How did it go?</legend>
        <div class="flex flex-wrap gap-2">
          <label class="chip"><input class="sr-only" type="radio" value="completed" bind:group={status} />Completed</label>
          <label class="chip"><input class="sr-only" type="radio" value="broken" bind:group={status} />Not completed</label>
        </div>
      </fieldset>
      <label class="block">
        <span class="label">Note</span>
        <textarea class="input" rows="2" bind:value={note}></textarea>
      </label>
      <p role="alert" class="text-sm font-medium text-danger empty:hidden">{error}</p>
      <button class="btn btn-primary w-full">{existing ? 'Save changes' : 'Save fast'}</button>
      {#if existing}
        <button
          type="button"
          class="btn-text text-danger"
          onclick={() => {
            close();
            removeFastWithUndo(existing);
          }}>Delete fast</button
        >
      {/if}
    </form>
  {/snippet}
</Sheet>
