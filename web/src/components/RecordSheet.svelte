<script lang="ts">
  import Plus from '@lucide/svelte/icons/plus';
  import X from '@lucide/svelte/icons/x';
  import { onMount, untrack } from 'svelte';
  import { relativeDay, timeKey } from '../lib/dates';
  import { KINDS, parseValues } from '../lib/measures';
  import { isJumaat, isKahfi, nameOn } from '../lib/names';
  import { store } from '../lib/store.svelte';
  import type { Activity, ActivityRecord, DateKey, Measure, ReflectionTag } from '../lib/types';
  import { KAHFI_TAGS, ZOHOR_TAG } from '../lib/templates';
  import { attempt, keepStorage, removeWithUndo, suggestedTime, ui, watchGoals } from '../lib/ui.svelte';
  import SheetNotice from './SheetNotice.svelte';

  interface Props {
    activity: Activity;
    date: DateKey;
    record?: ActivityRecord;
  }
  let { activity, date, record }: Props = $props();

  let dialog: HTMLDialogElement;
  let touched = false;
  let error = $state('');
  let saving = $state(false);

  // The sheet is recreated each time it opens, so these are starting values.
  const start = untrack(() => ({ activity, date, record }));
  // Editing keeps the units the record was made with, even if the activity changed since.
  const measures: Measure[] = [
    ...start.activity.measures.map((m) => {
      const used = start.record?.values.find((v) => v.measureId === m.id);
      return used ? { ...m, unit: used.unit } : m;
    }),
    ...(start.record?.values ?? [])
      .filter((v) => !start.activity.measures.some((m) => m.id === v.measureId))
      .map((v) => ({ id: v.measureId, kind: v.kind, unit: v.unit })),
  ];
  const journal = measures.some((m) => m.kind === 'journal');
  let values = $state<Record<string, number | null>>(
    Object.fromEntries(
      measures.map((m) => [m.id, start.record?.values.find((v) => v.measureId === m.id)?.value ?? null]),
    ),
  );
  let onDate = $state(start.date);
  let atTime = $state(
    start.record ? timeKey(new Date(start.record.at)) : suggestedTime(start.activity, start.date),
  );
  // Kept apart from the other tags, as only one can be chosen.
  const kahfi = isKahfi(start.activity);
  let amount = $state(kahfi ? start.record?.tagIds.find((id) => KAHFI_TAGS.includes(id)) : undefined);
  let tagIds = $state<string[]>((start.record?.tagIds ?? []).filter((id) => id !== ZOHOR_TAG && (!kahfi || !KAHFI_TAGS.includes(id))));
  let prayed = $state(start.record?.tagIds.includes(ZOHOR_TAG) ? 'Zohor' : 'Jumaat');
  const friday = $derived(isJumaat(activity, onDate || date));
  const instead = $derived(friday && prayed === 'Zohor' ? [ZOHOR_TAG] : []);
  const name = $derived(nameOn(activity, onDate || date, instead));
  let note = $state(start.record?.note ?? '');
  let newTag = $state('');
  let newTagKind = $state<ReflectionTag['kind'] | null>(null);

  const groups = [
    { kind: 'well', title: 'Went well' },
    { kind: 'improve', title: 'Needs improvement' },
  ] as const;
  const tags = $derived(store.tagsFor(activity, onDate || date, [...instead, ...tagIds]));
  const amounts = $derived(kahfi ? tags.filter((t) => KAHFI_TAGS.includes(t.id)) : []);
  const occurrence = $derived(store.occurrencesOn(date).find((o) => o.activity.id === activity.id));
  const undecided = $derived(!record && occurrence && occurrence.records.length === 0);
  const decided = $derived(occurrence?.status === 'missed' || occurrence?.status === 'skipped');

  onMount(() => {
    dialog.showModal();
    // Go straight to the number, which is what a new record is for.
    if (!record) dialog.querySelector<HTMLInputElement>('input[type="number"]')?.focus();
  });

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving) return;
    const parsed = parseValues(measures, values, note);
    if ('error' in parsed) {
      error = parsed.error;
      return;
    }
    if (kahfi && !amount) {
      error = 'Choose how much you recited.';
      return;
    }
    if (!onDate || !atTime || onDate > store.today) {
      error = 'Choose a date and time that isn’t in the future.';
      return;
    }
    saving = true;
    if (newTagKind && newTag.trim() && !(await addTag())) {
      saving = false;
      return;
    }
    const news = watchGoals();
    const saved = await attempt(() =>
      store.saveRecord(
        {
          activityId: activity.id,
          date: onDate,
          time: atTime,
          values: parsed.values,
          tagIds: [...instead, ...(amount ? [amount] : []), ...$state.snapshot(tagIds)],
          note,
        },
        record,
      ),
    );
    saving = false;
    if (!saved) return;
    keepStorage();
    dialog.close();
    ui.say((record ? 'Changes saved' : `${name} recorded`) + news());
  }

  async function decide(status: 'missed' | 'skipped' | null) {
    await attempt(() => store.setStatus([{ activityId: activity.id, date }], status));
    dialog.close();
  }

  async function addTag() {
    const kind = newTagKind;
    if (!kind || !newTag.trim()) return false;
    const id = await attempt(() => store.addTag(newTag, kind, activity.categoryId));
    if (!id) return false;
    if (!tagIds.includes(id)) tagIds.push(id);
    newTag = '';
    newTagKind = null;
    return true;
  }
</script>

<dialog
  bind:this={dialog}
  class="sheet"
  aria-labelledby="sheet-title"
  onclose={() => (ui.sheet = null)}
  onclick={(e) => {
    // Tapping outside closes, unless that would lose something typed.
    if (e.target === dialog && !touched) dialog.close();
  }}
>
  <form onsubmit={save} oninput={() => ((touched = true), (error = ''))} novalidate>
    <header class="flex items-start justify-between gap-3">
      <div>
        <h2 id="sheet-title" class="text-xl font-semibold break-words">{name}</h2>
        <p class="text-sm text-muted">
          {record ? 'Edit record' : 'New record'} · {relativeDay(date, store.today)}
        </p>
      </div>
      <button type="button" class="btn-icon -mt-2 -mr-2" aria-label="Close" onclick={() => dialog.close()}
        ><X size={20} aria-hidden="true" /></button
      >
    </header>

    <div class="mt-4 grid grid-cols-2 gap-3">
      {#each measures.filter((m) => m.kind !== 'journal') as measure (measure.id)}
        <label class="block">
          <span class="label"
            >{KINDS[measure.kind].label}{#if measure.unit}&nbsp;<span class="font-normal text-muted"
                >({measure.unit})</span
              >{/if}</span
          >
          <input
            class="input text-lg tabular-nums"
            type="number"
            step="any"
            inputmode={measure.kind === 'reps' ? 'numeric' : 'decimal'}
            bind:value={values[measure.id]}
          />
        </label>
      {/each}
    </div>

    {#snippet noteField()}
      <label class="mt-4 block">
        <span class="label">{journal ? 'Journal' : 'Note'}</span>
        <textarea class="input" rows={journal ? 6 : 2} bind:value={note}></textarea>
      </label>
    {/snippet}

    {#if journal}{@render noteField()}{/if}

    {#if friday}
      <fieldset class="mt-4">
        <legend class="label">What did you pray?</legend>
        <div class="flex flex-wrap gap-2">
          {#each ['Jumaat', 'Zohor'] as option (option)}
            <label class="chip">
              <input class="sr-only" type="radio" name="prayed" value={option} bind:group={prayed} />{option}
            </label>
          {/each}
        </div>
        <p class="mt-1.5 text-sm text-muted">Choose Zohor if you were travelling (musafir) or couldn’t go.</p>
      </fieldset>
    {/if}
    {#if kahfi}
      <fieldset class="mt-4">
        <legend class="label">How much?</legend>
        <div class="flex flex-wrap gap-2">
          {#each amounts as tag (tag.id)}
            <label class="chip">
              <input class="sr-only" type="radio" name="amount" value={tag.id} bind:group={amount} />{tag.label}
            </label>
          {/each}
        </div>
      </fieldset>
    {/if}

    {#each groups as { kind, title } (kind)}
      <fieldset class="mt-4">
        <legend class="label">{title}</legend>
        <div class="flex flex-wrap gap-2">
          {#each tags.filter((t) => t.kind === kind && !amounts.includes(t)) as tag (tag.id)}
            <label class="chip">
              <input class="sr-only" type="checkbox" value={tag.id} bind:group={tagIds} />{tag.label}
            </label>
          {/each}
          {#if newTagKind === kind}
            <!-- svelte-ignore a11y_autofocus -->
            <input
              class="input min-h-10 w-40 rounded-full py-1"
              aria-label="New tag"
              autofocus
              maxlength="60"
              bind:value={newTag}
              onkeydown={(e) => {
                if (e.key === 'Enter' && !e.isComposing) {
                  e.preventDefault();
                  addTag();
                }
              }}
            />
            <button type="button" class="btn-text min-h-10" onclick={addTag}>Add</button>
          {:else}
            <button
              type="button"
              class="chip text-muted"
              aria-label={`New tag for ${title.toLowerCase()}`}
              onclick={() => ((newTagKind = kind), (newTag = ''))}><Plus size={16} aria-hidden="true" />New tag</button
            >
          {/if}
        </div>
      </fieldset>
    {/each}

    {#if !journal}{@render noteField()}{/if}

    <div class="mt-4 grid grid-cols-2 gap-3">
      <label class="block">
        <span class="label">Date</span>
        <input class="input" type="date" max={store.today} bind:value={onDate} />
      </label>
      <label class="block">
        <span class="label">Time</span>
        <input class="input" type="time" bind:value={atTime} />
      </label>
    </div>

    <p role="alert" class="mt-3 text-sm font-medium text-danger empty:hidden">{error}</p>

    <button class="btn btn-primary mt-5 w-full" disabled={saving}>{record ? 'Save changes' : 'Save record'}</button>

    {#if record}
      <button
        type="button"
        class="btn-text mt-2 text-danger"
        onclick={() => {
          dialog.close();
          removeWithUndo(record, name);
        }}>Delete record</button
      >
    {:else if undecided}
      <div class="mt-3 flex items-center gap-2 text-sm text-muted">
        {#if decided}
          <span>Marked as {occurrence?.status}.</span>
          <button type="button" class="btn-text" onclick={() => decide(null)}>Clear</button>
        {:else}
          <span>Didn’t do it?</span>
          <button type="button" class="btn-text" onclick={() => decide('skipped')}>Skip</button>
          <button type="button" class="btn-text" onclick={() => decide('missed')}>Mark missed</button>
        {/if}
      </div>
    {/if}
  </form>
  <SheetNotice />
</dialog>
