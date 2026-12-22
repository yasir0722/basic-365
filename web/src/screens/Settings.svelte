<script lang="ts">
  import Download from '@lucide/svelte/icons/download';
  import { store } from '../lib/store.svelte';
  import { ui } from '../lib/ui.svelte';

  const themes = [
    ['system', 'Match device'],
    ['light', 'Light'],
    ['dark', 'Dark'],
  ] as const;
  let theme = $state(localStorage.getItem('theme') ?? 'system');

  function applyTheme() {
    if (theme === 'system') localStorage.removeItem('theme');
    else localStorage.setItem('theme', theme);
    dispatchEvent(new Event('themechange'));
  }

  function download() {
    const blob = new Blob([JSON.stringify(store.exportData(), null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `basic-365-${store.today}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    ui.say('Export downloaded');
  }
</script>

<h1 class="text-2xl font-semibold tracking-tight">Settings</h1>

<fieldset class="mt-6">
  <legend class="heading mb-2">Theme</legend>
  <div class="flex flex-wrap gap-2">
    {#each themes as [value, label] (value)}
      <label class="chip">
        <input class="sr-only" type="radio" name="theme" {value} bind:group={theme} onchange={applyTheme} />{label}
      </label>
    {/each}
  </div>
</fieldset>

<section class="mt-8">
  <h2 class="heading">Your data</h2>
  <p class="mt-1 text-muted">
    Everything is stored in this browser only. Clearing site data removes it, so download a copy now and then.
  </p>
  <button class="btn mt-3" onclick={download}><Download size={18} aria-hidden="true" />Download my data</button>
</section>
