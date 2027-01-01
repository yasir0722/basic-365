<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { store } from '../lib/store.svelte';
  import type { DateKey } from '../lib/types';
  import { attempt } from '../lib/ui.svelte';

  // Mounted fresh for each date.
  let { date }: { date: DateKey } = $props();

  let text = $state(untrack(() => store.reflection(date)));
  let progress = $state<'idle' | 'typing' | 'saved'>('idle');
  let timer: ReturnType<typeof setTimeout> | undefined;
  // The version the text builds on, so what another device wrote is never lost.
  let base = untrack(() => store.reflectionRow(date));
  let queue = Promise.resolve();

  // Shows what arrives from elsewhere, except while something here is unsaved.
  $effect(() => {
    const row = store.reflectionRow(date);
    if (progress === 'typing') return;
    base = row;
    const stored = row && !row.deletedAt ? row.text : '';
    // Spaces still being typed are not stored, and shouldn't disappear.
    if (stored !== untrack(() => text.trim())) text = stored;
  });

  function save() {
    clearTimeout(timer);
    // One at a time: each save builds on the one before.
    queue = queue.then(send);
  }
  async function send() {
    if (progress !== 'typing') return;
    const sent = text;
    await attempt(async () => {
      base = await store.saveReflection(date, sent, base);
      if (text === sent) progress = 'saved';
    });
  }
  function typed() {
    progress = 'typing';
    clearTimeout(timer);
    timer = setTimeout(save, 800);
  }
  onDestroy(save);
</script>

<svelte:document onvisibilitychange={() => document.visibilityState === 'hidden' && save()} />

<section class="mt-8">
  <div class="mb-2 flex items-baseline justify-between">
    <label for="reflection" class="heading">Reflection</label>
    <span role="status" class="text-sm text-muted">{progress === 'saved' ? 'Saved' : ''}</span>
  </div>
  <textarea
    id="reflection"
    class="input"
    rows="3"
    placeholder="How did the day go?"
    bind:value={text}
    oninput={typed}
    onblur={save}
  ></textarea>
</section>
