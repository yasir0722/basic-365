<script lang="ts">
  import CalendarCheck from '@lucide/svelte/icons/calendar-check';
  import CalendarDays from '@lucide/svelte/icons/calendar-days';
  import Goal from '@lucide/svelte/icons/goal';
  import Settings from '@lucide/svelte/icons/settings';
  import { onMount } from 'svelte';
  import RecordSheet from './components/RecordSheet.svelte';
  import ReminderPrompts from './components/ReminderPrompts.svelte';
  import { account } from './lib/account.svelte';
  import { isDateKey } from './lib/dates';
  import { store } from './lib/store.svelte';
  import { ui } from './lib/ui.svelte';
  import AccountScreen from './screens/Account.svelte';
  import Activities from './screens/Activities.svelte';
  import ActivityDetail from './screens/ActivityDetail.svelte';
  import ActivityForm from './screens/ActivityForm.svelte';
  import Calendar from './screens/Calendar.svelte';
  import Day from './screens/Day.svelte';
  import GoalDetail from './screens/GoalDetail.svelte';
  import GoalForm from './screens/GoalForm.svelte';
  import Goals from './screens/Goals.svelte';
  import SettingsScreen from './screens/Settings.svelte';
  import Wishlist from './screens/Wishlist.svelte';
  import Welcome from './screens/Welcome.svelte';

  let failed = $state(false);
  let slow = $state(false);

  onMount(() => {
    store.load().then(
      () => account.start().catch((error) => console.error('Accounts are unavailable', error)),
      (error) => {
        console.error(error);
        failed = true;
      },
    );
    const timer = setTimeout(() => (slow = true), 4000);
    const stops = [store.watch(), account.watch(), () => clearTimeout(timer)];
    return () => stops.forEach((stop) => stop());
  });

  const parts = $derived(ui.path.split('/').filter(Boolean));
  const section = $derived(parts[0] ?? 'today');
  const activity = $derived(section === 'activities' && parts[1] ? store.activity(parts[1]) : undefined);
  const goal = $derived(section === 'goals' && parts[1] ? store.goal(parts[1]) : undefined);
  const day = $derived(section === 'day' && isDateKey(parts[1] ?? '') ? parts[1] : store.today);

  const nav = [
    { href: '#/', label: 'Today', icon: CalendarCheck, on: ['today', 'day'] },
    { href: '#/goals', label: 'Plans', icon: Goal, on: ['goals', 'wishlist'] },
    { href: '#/calendar', label: 'Calendar', icon: CalendarDays, on: ['calendar'] },
    { href: '#/settings', label: 'Settings', icon: Settings, on: ['settings', 'account', 'activities'] },
  ];
</script>

{#if store.outdated && !store.ready}
  <main class="mx-auto max-w-md p-6 pt-24">
    <h1 class="text-xl font-semibold">Basic 365 was updated</h1>
    <p class="mt-2 text-muted">
      This window still has the old version. Close every Basic 365 window and tab, then open it again. Nothing has been
      deleted.
    </p>
    <button class="btn btn-primary mt-5" onclick={() => location.reload()}>Reload</button>
  </main>
{:else if failed}
  <main class="mx-auto max-w-md p-6 pt-24">
    <h1 class="text-xl font-semibold">Basic 365 can’t open its storage</h1>
    <p class="mt-2 text-muted">
      Your activities are kept in this browser. Private windows and some privacy settings block that. Allow
      site data for this page, then reload.
    </p>
    <button class="btn btn-primary mt-5" onclick={() => location.reload()}>Reload</button>
  </main>
{:else if !store.ready && slow}
  <main class="mx-auto max-w-md p-6 pt-24">
    <h1 class="text-xl font-semibold">Waiting for your data</h1>
    <p class="mt-2 text-muted">
      Another Basic 365 window or tab may be using it. Close any others, including ones in your browser, and this page
      will carry on by itself. Nothing has been deleted.
    </p>
    <button class="btn btn-primary mt-5" onclick={() => location.reload()}>Reload</button>
  </main>
{:else if store.ready}
  <div class="mx-auto max-w-4xl sm:grid sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-8 sm:px-6">
    <nav
      aria-label="Main"
      class="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] sm:sticky sm:top-0 sm:h-dvh sm:border-0 sm:bg-transparent sm:pt-10"
    >
      <p class="mb-6 hidden px-3 font-semibold sm:block">Basic 365</p>
      <ul class="flex sm:flex-col sm:gap-1">
        {#each nav as { href, label, icon: Icon, on } (href)}
          <li class="min-w-0 flex-1">
            <a
              {href}
              aria-current={on.includes(section) ? 'page' : undefined}
              class="flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-medium text-muted hover:text-ink aria-[current]:text-accent sm:min-h-11 sm:flex-row sm:justify-start sm:gap-3 sm:px-3 sm:text-[15px]"
            >
              <Icon size={20} aria-hidden="true" />{label}
            </a>
          </li>
        {/each}
      </ul>
    </nav>

    <main class="min-w-0 max-w-2xl px-4 pt-6 pb-36 sm:px-0 sm:pt-10 sm:pb-24">
      {#if store.outdated}
        <div role="alert" class="panel sticky top-2 z-10 mb-4 flex items-center justify-between gap-3 px-4 py-3">
          <p>Basic 365 was updated in another window. Reload to keep saving here.</p>
          <button class="btn shrink-0" onclick={() => location.reload()}>Reload</button>
        </div>
      {/if}
      {#if section === 'settings'}
        <SettingsScreen />
      {:else if section === 'account'}
        <AccountScreen />
      {:else if section === 'activities'}
        {#if parts[1] === 'new'}
          <ActivityForm />
        {:else if activity && parts[2] === 'edit'}
          {#key activity.id}<ActivityForm {activity} />{/key}
        {:else if activity}
          <ActivityDetail {activity} />
        {:else}
          <Activities />
        {/if}
      {:else if section === 'goals'}
        {#if parts[1] === 'new'}
          <GoalForm />
        {:else if goal && parts[2] === 'edit'}
          {#key goal.goal.id}<GoalForm view={goal} />{/key}
        {:else if goal}
          {#key goal.goal.id}<GoalDetail view={goal} />{/key}
        {:else}
          <Goals />
        {/if}
      {:else if section === 'wishlist'}
        <Wishlist />
      {:else if section === 'calendar'}
        {#key parts[1]}<Calendar initial={isDateKey(parts[1] ?? '') ? parts[1] : undefined} />{/key}
      {:else if store.activities.length === 0}
        <Welcome />
      {:else}
        <Day date={day} />
      {/if}
    </main>
  </div>

  <ReminderPrompts />
  {#if ui.sheet}
    {#key ui.sheet}<RecordSheet {...ui.sheet} />{/key}
  {/if}
{/if}

<div
  role="status"
  class="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 flex justify-center px-4 sm:bottom-6"
>
  {#if ui.toast}
    <div
      class="pointer-events-auto flex max-w-full flex-wrap items-center gap-x-1 rounded-xl bg-ink py-1 pr-2 pl-4 text-[15px] text-bg shadow-lg"
    >
      <span class="py-2 pr-2">{ui.toast.text}</span>
      {#each ui.toast.actions as action (action.label)}
        <button
          class="min-h-10 rounded-lg px-2 font-semibold underline underline-offset-3"
          onclick={() => {
            ui.hush();
            action.run();
          }}>{action.label}</button
        >
      {/each}
    </div>
  {/if}
</div>
