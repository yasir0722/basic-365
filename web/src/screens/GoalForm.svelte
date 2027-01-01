<script lang="ts">
  import { untrack } from 'svelte';
  import { goalError, goalHeadline, GOAL_KINDS, valueFor } from '../lib/goals';
  import { KINDS } from '../lib/measures';
  import { store, type GoalInput, type GoalView } from '../lib/store.svelte';
  import type { GoalKind, MeasureKind } from '../lib/types';
  import { attempt, keepStorage, ui } from '../lib/ui.svelte';

  let { view }: { view?: GoalView } = $props();

  // The form is recreated per goal, so these are starting values.
  const original = untrack(() => view);
  const existing = original?.goal;

  let title = $state(existing?.title ?? '');
  let kind = $state<GoalKind>(existing?.kind ?? 'total');
  let activityIds = $state<string[]>(original?.activities.map((a) => a.id) ?? []);
  let chosenMeasure = $state<MeasureKind | 'sessions' | null>(existing ? (existing.measure ?? 'sessions') : null);
  let chosenUnit = $state(existing?.unit ?? '');
  let target = $state<number | null>(existing?.target ?? null);
  let typedBaseline = $state<number | null>(existing?.baseline ?? null);
  let baselineTouched = $state(Boolean(existing));
  let startsOn = $state(existing?.startsOn ?? store.today);
  let endsOn = $state(existing?.endsOn ?? '');
  let error = $state('');
  let saving = $state(false);

  const measured = $derived(kind === 'latest' || kind === 'best' || kind === 'total');
  const choices = $derived(
    store.activities.filter(
      (a) =>
        (!a.archived || activityIds.includes(a.id)) &&
        // These two need a number to look at.
        (!(kind === 'latest' || kind === 'best') || a.measures.some((m) => m.kind !== 'journal')),
    ),
  );
  const selected = $derived(choices.filter((a) => activityIds.includes(a.id)));

  const measures = $derived.by(() => {
    const found = new Set<MeasureKind | 'sessions'>(
      selected.flatMap((a) => a.measures.map((m) => m.kind)).filter((k) => k !== 'journal'),
    );
    if (existing?.measure) found.add(existing.measure);
    if (kind === 'total') found.add('sessions');
    return [...found];
  });
  const measure = $derived(
    chosenMeasure && measures.includes(chosenMeasure) ? chosenMeasure : (measures[0] ?? null),
  );
  const units = $derived.by(() => {
    if (!measure || measure === 'sessions') return [];
    const used = selected.flatMap((a) => a.measures.filter((m) => m.kind === measure).map((m) => m.unit));
    // The unit already in use comes first, so it is the default.
    return [...new Set([...(existing?.measure === measure ? [existing.unit] : []), ...used, ...KINDS[measure].units])];
  });
  const unit = $derived(units.includes(chosenUnit) ? chosenUnit : (units[0] ?? ''));
  const without = $derived(
    measured && measure && measure !== 'sessions'
      ? selected.filter((a) => !a.measures.some((m) => m.kind === measure)).map((a) => a.name)
      : [],
  );

  const draft: GoalInput = $derived({
    title,
    kind,
    measure: measured && measure !== 'sessions' ? measure : null,
    unit: measured ? unit : '',
    target: target ?? NaN,
    baseline: null,
    startsOn,
    endsOn: endsOn || null,
  });
  /** The newest measurement so far is the natural place to start from. */
  const latest = $derived.by(() => {
    if (kind !== 'latest' || !draft.measure) return null;
    const records = selected.flatMap((a) => store.recordsOf(a.id)).sort((a, b) => b.at.localeCompare(a.at));
    for (const record of records) {
      const value = valueFor(draft, record);
      if (value !== null) return Math.round(value * 100) / 100;
    }
    return null;
  });
  const baseline = $derived(baselineTouched ? typedBaseline : latest);
  const input: GoalInput = $derived({ ...draft, baseline: kind === 'latest' ? baseline : null });
  const ids = $derived(selected.map((a) => a.id));
  const problem = $derived(
    goalError(input, ids.length) ?? (measured && !measure ? 'Choose an activity that records a number.' : null),
  );
  const preview = $derived.by(() => {
    if (kind === 'milestone' || goalError({ ...input, title: 'x' }, ids.length)) return null;
    return goalHeadline(input, store.progressOf(input, selected)).join(' ');
  });

  const back = existing ? `/goals/${existing.id}` : '/goals';

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving) return;
    error = problem ?? '';
    if (error) return;
    saving = true;
    await attempt(async () => {
      const id = await store.saveGoal(input, ids, existing, original?.activities.map((a) => a.id));
      keepStorage();
      ui.say(existing ? 'Changes saved' : `${title.trim()} added`);
      ui.go(`/goals/${id}`, true);
    });
    saving = false;
  }
</script>

<h1 class="text-2xl font-semibold tracking-tight">{existing ? 'Edit goal' : 'New goal'}</h1>

<form class="mt-6 space-y-7" onsubmit={save} oninput={() => (error = '')} novalidate>
  <label class="block">
    <span class="label">Name</span>
    <input class="input" maxlength="80" autocomplete="off" placeholder={GOAL_KINDS[kind].hint} bind:value={title} />
  </label>

  {#if !existing}
    <fieldset>
      <legend class="label">What kind of goal is it?</legend>
      <div class="panel divide-y divide-line">
        {#each Object.entries(GOAL_KINDS) as [value, info] (value)}
          <label class="flex min-h-14 items-center gap-3 px-4 py-2">
            <input type="radio" name="kind" class="size-5 shrink-0 accent-accent" {value} bind:group={kind} />
            <span>
              <span class="block font-medium">{info.label}</span>
              <span class="block text-sm text-muted">{info.hint}</span>
            </span>
          </label>
        {/each}
      </div>
    </fieldset>
  {/if}

  <fieldset>
    <legend class="label"
      >Activities that count{#if kind === 'milestone'}&nbsp;<span class="font-normal text-muted">(optional)</span>{/if}</legend
    >
    {#if kind === 'milestone'}
      <p class="mb-2 text-sm text-muted">
        You’ll tick items off by hand. Linking an activity just keeps the two together.
      </p>
    {/if}
    {#if choices.length}
      <div class="flex flex-wrap gap-2">
        {#each choices as activity (activity.id)}
          <label class="chip max-w-full">
            <input class="sr-only" type="checkbox" value={activity.id} bind:group={activityIds} />
            <span class="truncate">{activity.name}</span>
          </label>
        {/each}
      </div>
    {:else}
      <p class="text-muted">
        {store.activeActivities.length ? 'None of your activities record a number yet.' : 'You have no activities yet.'}
        <a class="font-medium text-accent underline" href="#/activities/new">Create one</a>
      </p>
    {/if}
  </fieldset>

  {#if measured && measures.length > 0 && selected.length}
    <div class="grid grid-cols-2 gap-3">
      <label class="block">
        <span class="label">Count</span>
        <select class="input" bind:value={() => measure, (v) => (chosenMeasure = v)}>
          {#each measures as m (m)}<option value={m}>{m === 'sessions' ? 'Sessions' : KINDS[m].label}</option>{/each}
        </select>
      </label>
      {#if units.length > 1}
        <label class="block">
          <span class="label">Unit</span>
          <select class="input" bind:value={() => unit, (v) => (chosenUnit = v)}>
            {#each units as u (u)}<option value={u}>{u || 'No unit'}</option>{/each}
          </select>
        </label>
      {/if}
    </div>
    {#if without.length}
      <p class="-mt-4 text-sm text-warn">
        {without.join(', ')} {without.length === 1 ? 'doesn’t' : 'don’t'} record this, so {without.length === 1
          ? 'it'
          : 'they'} won’t count.
      </p>
    {/if}
  {/if}

  <div class="grid grid-cols-2 gap-3">
    {#if kind === 'latest'}
      <label class="block">
        <span class="label">Starting from {#if unit}<span class="font-normal text-muted">({unit})</span>{/if}</span>
        <input
          class="input tabular-nums"
          type="number"
          step="any"
          inputmode="decimal"
          bind:value={() => baseline, (v) => ((typedBaseline = v), (baselineTouched = true))}
        />
      </label>
    {/if}
    <label class="block">
      <span class="label">
        {kind === 'habit' ? 'Sessions per week' : kind === 'milestone' ? 'How many' : 'Target'}
        {#if measured && unit}<span class="font-normal text-muted">({unit})</span>{/if}
      </span>
      <input class="input tabular-nums" type="number" step="any" min="0" inputmode="decimal" bind:value={target} />
    </label>
  </div>

  <fieldset>
    <legend class="sr-only">Dates</legend>
    <div class="grid grid-cols-2 gap-3">
      <label class="block">
        <span class="label">Start date</span>
        <input class="input" type="date" bind:value={startsOn} />
      </label>
      <label class="block">
        <span class="label">Target date <span class="font-normal text-muted">(optional)</span></span>
        <input class="input" type="date" min={startsOn} bind:value={endsOn} />
      </label>
    </div>
    {#if kind !== 'milestone'}
      <p class="mt-2 text-sm text-muted">
        Records from the start date on count, including ones you’ve already made.
        {#if startsOn > `${store.today.slice(0, 4)}-01-01`}
          <button type="button" class="btn-text min-h-8 px-0 text-sm" onclick={() => (startsOn = `${store.today.slice(0, 4)}-01-01`)}
            >Start from 1 January</button
          >
        {/if}
      </p>
    {/if}
  </fieldset>

  {#if preview}<p class="tabular-nums" aria-live="polite">So far: <strong class="font-semibold">{preview}</strong></p>{/if}
  <p role="alert" class="text-sm font-medium text-danger empty:hidden">{error}</p>

  <div class="flex gap-3">
    <button class="btn btn-primary" disabled={saving}>{existing ? 'Save changes' : 'Add goal'}</button>
    <a class="btn" href={`#${back}`}>Cancel</a>
  </div>
</form>
