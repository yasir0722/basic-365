<script lang="ts">
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import Plus from '@lucide/svelte/icons/plus';
  import GoalRow from '../components/GoalRow.svelte';
  import { formatDate, timeKey } from '../lib/dates';
  import { describeMeasures, formatValue } from '../lib/measures';
  import { REMINDER_OPTIONS } from '../lib/reminders';
  import { describeRule } from '../lib/schedule';
  import { store } from '../lib/store.svelte';
  import { KAHFI_TAGS, ZOHOR_TAG } from '../lib/templates';
  import type { Activity } from '../lib/types';
  import { attempt, ui } from '../lib/ui.svelte';

  let { activity }: { activity: Activity } = $props();

  let limit = $state(50);
  let confirm: HTMLDialogElement;
  const schedule = $derived(store.scheduleOf(activity.id));
  const reminder = $derived(
    schedule?.time ? REMINDER_OPTIONS.find(([minutes]) => minutes === activity.remindBefore)?.[1] : undefined,
  );
  const goals = $derived(store.goals.filter((v) => v.activities.some((a) => a.id === activity.id)));
  const records = $derived([...store.recordsOf(activity.id)].reverse());

  async function archive() {
    const { id, name, archived } = activity;
    await attempt(async () => {
      await store.setArchived(id, !archived);
      ui.say(archived ? `${name} restored` : `${name} archived`);
    });
  }
  async function remove() {
    const { id, name } = activity;
    confirm.close();
    await attempt(async () => {
      await store.deleteActivity(id);
      ui.say(`${name} deleted`);
      ui.go('/activities', true);
    });
  }
</script>

<a class="btn-text -ml-2" href="#/activities"><ChevronLeft size={18} aria-hidden="true" />Activities</a>
<header class="mt-1">
  <h1 class="text-2xl font-semibold tracking-tight break-words">{activity.name}</h1>
  <p class="mt-1 text-muted">
    {store.categoryName(activity.categoryId)} · {activity.archived || !schedule
      ? 'Archived'
      : describeRule(schedule)} · {describeMeasures(activity.measures)}
    {#if reminder}· Reminder {reminder.toLowerCase()}{/if}
  </p>
</header>

<div class="mt-4 flex flex-wrap gap-2">
  {#if !activity.archived}
    <button class="btn btn-primary" onclick={() => ui.open(activity, store.today)}
      ><Plus size={18} aria-hidden="true" />Record</button
    >
  {/if}
  <a class="btn" href={`#/activities/${activity.id}/edit`}>Edit</a>
  <button class="btn" onclick={archive}>{activity.archived ? 'Restore' : 'Archive'}</button>
</div>

{#if goals.length}
  <section class="mt-8">
    <h2 class="heading mb-2">Counts towards</h2>
    <ul class="panel divide-y divide-line">
      {#each goals as view (view.goal.id)}<GoalRow {view} />{/each}
    </ul>
  </section>
{/if}

<section class="mt-8">
  <h2 class="heading mb-2">History{records.length ? ` (${records.length})` : ''}</h2>
  {#if records.length}
    <ul class="panel divide-y divide-line">
      {#each records.slice(0, limit) as record (record.id)}
        {const tags = $derived(record.tagIds.flatMap((id) => store.tag(id) ?? []))}
        <li>
          <button class="w-full px-4 py-3 text-left" onclick={() => ui.open(activity, record.date, record)}>
            <span class="flex items-baseline justify-between gap-3">
              <span class="font-medium tabular-nums"
                >{record.values.length ? record.values.map(formatValue).join(' · ') : 'Done'}</span
              >
              <span class="shrink-0 text-sm text-muted tabular-nums">
                {formatDate(record.date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}, {timeKey(
                  new Date(record.at),
                )}
              </span>
            </span>
            {#each tags as tag (tag.id)}
              <span class="mt-1 block text-sm text-muted"
                >{tag.id === ZOHOR_TAG || KAHFI_TAGS.includes(tag.id) ? '' : tag.kind === 'well' ? 'Went well: ' : 'Needs improvement: '}{tag.label}</span
              >
            {/each}
            {#if record.note}<span class="mt-1 block text-sm break-words whitespace-pre-line">{record.note}</span>{/if}
          </button>
        </li>
      {/each}
    </ul>
    {#if records.length > limit}
      <button class="btn-text mt-2" onclick={() => (limit += 100)}>Show older records</button>
    {/if}
  {:else}
    <p class="text-muted">Nothing recorded yet.</p>
  {/if}
</section>

<button class="btn-text mt-10 -ml-2 text-danger" onclick={() => confirm.showModal()}>Delete activity</button>

<dialog bind:this={confirm} class="sheet" aria-labelledby="delete-title">
  <h2 id="delete-title" class="text-xl font-semibold">Delete {activity.name}?</h2>
  <p class="mt-2 text-muted">
    {records.length
      ? `Its ${records.length} ${records.length === 1 ? 'record' : 'records'} will be deleted too.`
      : 'It has no records yet.'}
    {#if goals.length && records.length}Progress towards {goals.map((v) => v.goal.title).join(', ')} will drop.{/if}
    This can’t be undone.
    {#if !activity.archived}Archive it instead to keep the history.{/if}
  </p>
  <div class="mt-5 flex justify-end gap-3">
    <button class="btn" onclick={() => confirm.close()}>Cancel</button>
    <button class="btn border-danger text-danger" onclick={remove}>Delete activity</button>
  </div>
</dialog>
