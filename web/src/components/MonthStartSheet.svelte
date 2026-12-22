<script lang="ts">
  import { untrack } from 'svelte';
  import { formatDate } from '../lib/dates';
  import { HIJRI_MONTHS, type HijriMonth } from '../lib/hijri';
  import { store } from '../lib/store.svelte';
  import { attempt, keepStorage, ui } from '../lib/ui.svelte';
  import Sheet from './Sheet.svelte';

  let { month, onclose }: { month: HijriMonth; onclose: () => void } = $props();

  // Mounted fresh each time it opens.
  const { key, start, name } = untrack(() => ({
    key: month.key,
    start: month.start,
    name: `${HIJRI_MONTHS[month.month - 1]} ${month.year}`,
  }));
  const options = store.hijri.possibleStarts(key) ?? [start, start];
  const previous = store.hijri.previousName(key);
  let choice = $state(start);

  async function apply(value: string | null, close: () => void) {
    await attempt(async () => {
      await store.setHijriStart(key, value);
      if (value) keepStorage();
      ui.say(value ? `${name} confirmed` : `${name} is back to its original date`);
    });
    close();
  }
</script>

<Sheet title={`When does ${name} begin?`} {onclose}>
  {#snippet children(close)}
    <p class="text-muted">
      Choose the date from the official announcement. Later months move with it if they need to.
    </p>
    <fieldset class="panel mt-4 divide-y divide-line">
      <legend class="sr-only">Start date</legend>
      {#each options as option, i (option)}
        <label class="flex min-h-14 items-center gap-3 px-4 py-2">
          <input type="radio" class="size-5 shrink-0 accent-accent" value={option} bind:group={choice} />
          <span>
            <span class="block font-medium"
              >{formatDate(option, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span
            >
            <span class="block text-sm text-muted">{previous} has {29 + i} days</span>
          </span>
        </label>
      {/each}
    </fieldset>
    <button class="btn btn-primary mt-5 w-full" onclick={() => apply(choice, close)}>Confirm this date</button>
    {#if store.isConfirmed(key)}
      <button class="btn-text mt-2" onclick={() => apply(null, close)}>Undo my change</button>
    {/if}
  {/snippet}
</Sheet>
