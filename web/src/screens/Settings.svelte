<script lang="ts">
  import Download from '@lucide/svelte/icons/download';
  import { notifier } from '../lib/notifier.svelte';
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
  <h2 class="heading">Reminders</h2>
  <p class="mt-1 text-muted">
    Set a reminder on any activity that has a time. A daily check-in covers the rest: it only appears if something is
    still open.
  </p>
  <div class="mt-3 flex items-end gap-2">
    <label class="block w-40">
      <span class="label">Daily check-in</span>
      <input class="input" type="time" value={notifier.checkInTime} onchange={(e) => notifier.setCheckIn(e.currentTarget.value)} />
    </label>
    {#if notifier.checkInTime}<button class="btn-text" onclick={() => notifier.setCheckIn('')}>Turn off</button>{/if}
  </div>

  <h3 class="mt-5 font-medium">Notifications on this device</h3>
  {#if !notifier.supported}
    <p class="mt-1 text-muted">
      This browser can’t show notifications. On iPhone and iPad, add Basic 365 to your Home Screen and open it from there.
    </p>
  {:else if notifier.enabled}
    <p class="mt-1 text-muted">
      On. They arrive while Basic 365 is open in the background, but not once it’s fully closed.
    </p>
    <div class="mt-3 flex flex-wrap gap-2">
      <button class="btn" onclick={notifier.test}>Send a test</button>
      <button class="btn" onclick={() => notifier.turnOff()}>Turn off</button>
    </div>
  {:else if notifier.permission === 'denied'}
    <p class="mt-1 text-muted">
      Blocked for this site. Allow notifications in your browser’s site settings, then reload. Reminders still appear inside the app.
    </p>
  {:else}
    <p class="mt-1 text-muted">
      Off. Reminders appear inside the app. Notifications also reach you while it’s open in the background, but not once it’s fully closed.
    </p>
    <button class="btn mt-3" onclick={() => notifier.turnOn()}>Turn on notifications</button>
  {/if}
</section>

<section class="mt-8">
  <h2 class="heading">Your data</h2>
  <p class="mt-1 text-muted">
    Everything is stored in this browser only. Clearing site data removes it, so download a copy now and then.
  </p>
  <button class="btn mt-3" onclick={download}><Download size={18} aria-hidden="true" />Download my data</button>
</section>
