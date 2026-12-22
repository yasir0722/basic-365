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

  async function save() {
    clearTimeout(timer);
    if (progress !== 'typing') return;
    const sent = text;
    await attempt(async () => {
      await store.saveReflection(date, sent);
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
