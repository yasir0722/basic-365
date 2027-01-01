<script lang="ts">
  import Bell from '@lucide/svelte/icons/bell';
  import X from '@lucide/svelte/icons/x';
  import { untrack } from 'svelte';
  import { notifier } from '../lib/notifier.svelte';
  import type { Reminder } from '../lib/reminders';
  import { store } from '../lib/store.svelte';
  import { quickRecord, ui } from '../lib/ui.svelte';

  // Runs with the store's clock, and when a check-in time is set.
  $effect(() => {
    void store.now;
    void notifier.checkInTime;
    untrack(() => notifier.check().catch((error) => console.error('Reminders failed', error)));
  });

  function act(reminder: Reminder) {
    const activity = reminder.activityId && store.activity(reminder.activityId);
    notifier.dismiss(reminder);
    if (activity && reminder.date <= store.today) quickRecord(activity, reminder.date);
    else ui.go(activity || reminder.late ? `/day/${reminder.date}` : '/');
  }
</script>

<div role="status" class="pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-20 flex flex-col items-center gap-2 p-3">
  {#each notifier.open.slice(0, 3) as reminder (reminder.key)}
    <div class="panel pointer-events-auto w-full max-w-md py-2 pr-1 pl-4 shadow-lg">
      <div class="flex items-start gap-3">
        <Bell size={18} class="mt-1 shrink-0 text-accent" aria-hidden="true" />
        <p class="min-w-0 flex-1">
          <span class="block font-medium break-words">{reminder.title}</span>
          <span class="block text-sm text-muted">{reminder.body}</span>
        </p>
        <button class="btn-icon -mt-1" aria-label={`Dismiss ${reminder.title}`} onclick={() => notifier.dismiss(reminder)}
          ><X size={18} aria-hidden="true" /></button
        >
      </div>
      <div class="ml-5 flex gap-2">
        <button class="btn-text" onclick={() => act(reminder)}
          >{!reminder.activityId ? (reminder.late ? 'Open that day' : 'Open today') : reminder.date > store.today ? 'View' : 'Record'}</button
        >
        <button class="btn-text" onclick={() => notifier.snooze(reminder)}>In 10 minutes</button>
      </div>
    </div>
  {/each}
</div>
