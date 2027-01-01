<script lang="ts">
  import { untrack } from 'svelte';
  import { formatHijri, HIJRI_MONTHS } from '../lib/hijri';
  import { store } from '../lib/store.svelte';
  import type { CalendarEvent, DateKey } from '../lib/types';
  import { attempt, attemptOnce, keepStorage, ui } from '../lib/ui.svelte';
  import Sheet from './Sheet.svelte';

  let { date, event: given, onclose }: { date: DateKey; event?: CalendarEvent; onclose: () => void } = $props();

  // Mounted fresh each time it opens.
  const existing = untrack(() => given);
  let title = $state(existing?.title ?? '');
  let on = $state(existing?.date ?? untrack(() => date));
  let repeats = $state<CalendarEvent['repeats']>(existing?.repeats ?? 'none');
  let note = $state(existing?.note ?? '');
  let error = $state('');

  const hijri = $derived(on ? store.hijri.on(on) : null);

  async function save(e: SubmitEvent, close: () => void) {
    e.preventDefault();
    if (!title.trim() || !on) {
      error = title.trim() ? 'Choose a date.' : 'Give the event a name.';
      return;
    }
    if (await attemptOnce('event', () => store.saveEvent({ title, date: on, repeats, note }, existing))) {
      keepStorage();
      close();
      ui.say(existing ? 'Changes saved' : `${title.trim()} added`);
    }
  }
  function remove(close: () => void) {
    if (!existing) return;
    close();
    attempt(async () => {
      await store.deleteEvent(existing);
      ui.say(`${existing.title} deleted`, [
        { label: 'Undo', run: () => attempt(() => store.restoreEvent(existing)) },
      ]);
    });
  }
</script>

<Sheet title={existing ? 'Edit event' : 'New event'} {onclose}>
  {#snippet children(close)}
    <form class="space-y-4" onsubmit={(e) => save(e, close)} oninput={() => (error = '')} novalidate>
      <label class="block">
        <span class="label">Name</span>
        <input class="input" maxlength="80" autocomplete="off" bind:value={title} />
      </label>
      <label class="block">
        <span class="label">Date</span>
        <input class="input" type="date" bind:value={on} />
        {#if hijri}<span class="mt-1 block text-sm text-muted">{formatHijri(hijri)}</span>{/if}
      </label>
      <label class="block">
        <span class="label">Repeats</span>
        <select class="input" bind:value={repeats}>
          <option value="none">Never</option>
          <option value="yearly">Every year on this date</option>
          {#if hijri}<option value="hijri-yearly">Every {hijri.day} {HIJRI_MONTHS[hijri.month - 1]}</option>{/if}
        </select>
      </label>
      <label class="block">
        <span class="label">Note</span>
        <textarea class="input" rows="2" bind:value={note}></textarea>
      </label>
      <p role="alert" class="text-sm font-medium text-danger empty:hidden">{error}</p>
      <button class="btn btn-primary w-full">{existing ? 'Save changes' : 'Add event'}</button>
      {#if existing}
        <button type="button" class="btn-text text-danger" onclick={() => remove(close)}>Delete event</button>
      {/if}
    </form>
  {/snippet}
</Sheet>
