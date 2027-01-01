<script lang="ts">
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Plus from '@lucide/svelte/icons/plus';
  import { describeMeasures } from '../lib/measures';
  import { describeRule } from '../lib/schedule';
  import { store } from '../lib/store.svelte';
  import type { Activity } from '../lib/types';

  const groups = $derived(
    store.categories
      .map((c) => ({ ...c, items: store.activeActivities.filter((a) => a.categoryId === c.id) }))
      .filter((g) => g.items.length),
  );
  const archived = $derived(store.activities.filter((a) => a.archived));
</script>

{#snippet row(activity: Activity)}
  {const schedule = $derived(store.scheduleOf(activity.id))}
  <li>
    <a href={`#/activities/${activity.id}`} class="flex min-h-14 items-center gap-3 px-4 py-2">
      <span class="min-w-0 flex-1">
        <span class="block font-medium break-words">{activity.name}</span>
        <span class="block text-sm text-muted">
          {activity.archived || !schedule ? 'Archived' : describeRule(schedule)} · {describeMeasures(
            activity.measures,
          )}
        </span>
      </span>
      <ChevronRight size={18} class="shrink-0 text-muted" aria-hidden="true" />
    </a>
  </li>
{/snippet}

<a class="btn-text -ml-2" href="#/settings"><ArrowLeft size={18} aria-hidden="true" />Settings</a>
<header class="mt-2 flex items-center justify-between gap-4">
  <h1 class="text-2xl font-semibold tracking-tight">Activities</h1>
  <a class="btn btn-primary" href="#/activities/new"><Plus size={18} aria-hidden="true" />New activity</a>
</header>

{#if store.activities.length === 0}
  <p class="mt-6 text-muted">
    No activities yet. Create your own, or <a class="font-medium text-accent underline" href="#/"
      >choose from suggestions</a
    >.
  </p>
{/if}

{#each groups as group (group.id)}
  <section class="mt-6">
    <h2 class="heading mb-2">{group.name}</h2>
    <ul class="panel divide-y divide-line">
      {#each group.items as activity (activity.id)}{@render row(activity)}{/each}
    </ul>
  </section>
{/each}

{#if archived.length}
  <details class="mt-8">
    <summary class="heading min-h-11 content-center">Archived ({archived.length})</summary>
    <ul class="panel mt-2 divide-y divide-line">
      {#each archived as activity (activity.id)}{@render row(activity)}{/each}
    </ul>
  </details>
{/if}
