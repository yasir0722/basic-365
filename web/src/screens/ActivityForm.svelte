<script lang="ts">
  import Plus from '@lucide/svelte/icons/plus';
  import { untrack } from 'svelte';
  import { WEEKDAYS } from '../lib/dates';
  import FridayChoice from '../components/FridayChoice.svelte';
  import { isZohor } from '../lib/names';
  import { KINDS, newMeasure } from '../lib/measures';
  import { REMINDER_OPTIONS } from '../lib/reminders';
  import { defaultRule, ruleError } from '../lib/schedule';
  import { notifier } from '../lib/notifier.svelte';
  import { store } from '../lib/store.svelte';
  import { TEMPLATES, type Template } from '../lib/templates';
  import type { Activity, Measure, MeasureKind, ScheduleKind, ScheduleRule } from '../lib/types';
  import { attempt, attemptOnce, keepStorage, ui } from '../lib/ui.svelte';

  let { activity }: { activity?: Activity } = $props();

  // The form is recreated per activity, so these are starting values.
  const original = untrack(() => activity);
  const current = original && store.scheduleOf(original.id);
  let name = $state(original?.name ?? '');
  let categoryId = $state(original?.categoryId ?? store.categories[0].id);
  let newCategory = $state('');
  let measures = $state<Measure[]>((original?.measures ?? []).map((m) => ({ ...m })));
  let rule = $state<ScheduleRule>(
    current
      ? {
          kind: current.kind,
          days: [...current.days],
          target: current.target,
          time: current.time,
          windowMinutes: current.windowMinutes,
        }
      : defaultRule(),
  );
  let jumaat = $state(original?.jumaat !== false);
  let remindBefore = $state<number | null>(original?.remindBefore ?? null);
  let error = $state('');
  let saving = $state(false);

  const schedules: { kind: ScheduleKind; label: string }[] = [
    { kind: 'daily', label: 'Every day' },
    { kind: 'weekdays', label: 'Certain days' },
    { kind: 'weekly-target', label: 'Times a week' },
    { kind: 'none', label: 'No schedule' },
  ];
  const windows = [
    [15, '15 minutes'],
    [30, '30 minutes'],
    [60, '1 hour'],
    [120, '2 hours'],
    [240, '4 hours'],
    [480, '8 hours'],
  ] as const;

  function toggleKind(kind: MeasureKind) {
    if (measures.some((m) => m.kind === kind)) {
      measures = measures.filter((m) => m.kind !== kind);
    } else {
      // Bring back the original measure so its history stays connected.
      const before = original?.measures.find((m) => m.kind === kind);
      measures = [...measures, before ? { ...before } : newMeasure(kind)];
    }
  }

  const suggestions = $derived(
    TEMPLATES.filter((t) => !store.activities.some((a) => a.name.trim().toLowerCase() === t.name.toLowerCase())),
  );
  const addReady = (template: Template) =>
    attemptOnce(`template ${template.name}`, async () => {
      await store.addTemplates([template]);
      keepStorage();
      ui.say(`${template.name} added`);
      ui.go('/activities', true);
    });

  const back = original ? `/activities/${original.id}` : '/activities';

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving) return;
    error = '';
    if (!name.trim()) error = 'Give the activity a name.';
    else if (categoryId === 'new' && !newCategory.trim()) error = 'Name the new category.';
    else error = ruleError(rule) ?? '';
    if (error) return;

    saving = true;
    await attempt(async () => {
      const input = {
        name,
        categoryId: categoryId === 'new' ? await store.addCategory(newCategory) : categoryId,
        measures: $state.snapshot(measures).map((m) => ({ ...m, unit: m.unit.trim() })),
        rule: { ...$state.snapshot(rule), time: rule.time || null },
        remindBefore,
        ...(isZohor(name) ? { jumaat } : {}),
      };
      if (original) await store.updateActivity(original.id, input, { activity: original, rule: current });
      else await store.addActivities([input]);
      keepStorage();
      ui.say(original ? 'Changes saved' : `${name.trim()} added`);
      ui.go(back, true);
    });
    saving = false;
  }
</script>

<h1 class="text-2xl font-semibold tracking-tight">{original ? 'Edit activity' : 'New activity'}</h1>

{#if !original && suggestions.length}
  <section class="mt-6">
    <h2 class="label">Ready-made</h2>
    <div class="flex flex-wrap gap-2">
      {#each suggestions as template (template.name)}
        <button type="button" class="chip" onclick={() => addReady(template)}
          ><Plus size={16} class="text-accent" aria-hidden="true" />{template.name}</button
        >
      {/each}
    </div>
  </section>
{/if}

<form class="mt-6 space-y-7" onsubmit={save} novalidate>
  <label class="block">
    <span class="label">Name</span>
    <input class="input" maxlength="80" autocomplete="off" bind:value={name} />
  </label>

  {#if isZohor(name)}<FridayChoice bind:jumaat />{/if}

  <div>
    <label class="label" for="category">Category</label>
    <select id="category" class="input" bind:value={categoryId}>
      {#each store.categories as category (category.id)}
        <option value={category.id}>{category.name}</option>
      {/each}
      <option value="new">New category…</option>
    </select>
    {#if categoryId === 'new'}
      <input class="input mt-2" aria-label="New category name" placeholder="Category name" maxlength="40" bind:value={newCategory} />
    {/if}
  </div>

  <fieldset>
    <legend class="label">What do you record?</legend>
    <p class="mb-2 text-sm text-muted">
      Leave these off to just tick it as done. Choose more than one if you like, such as distance and duration.
    </p>
    <div class="flex flex-wrap gap-2">
      {#each Object.entries(KINDS) as [kind, info] (kind)}
        <button
          type="button"
          class="chip"
          aria-pressed={measures.some((m) => m.kind === kind)}
          onclick={() => toggleKind(kind as MeasureKind)}>{info.label}</button
        >
      {/each}
    </div>
    {#each measures.filter((m) => m.kind !== 'journal' && m.kind !== 'reps') as measure (measure.id)}
      {const info = $derived(KINDS[measure.kind])}
      <label class="mt-3 flex items-center gap-3">
        <span class="w-40 text-[15px]">{info.label} unit</span>
        {#if info.units.length}
          <select class="input flex-1" bind:value={measure.unit}>
            {#each info.units as unit (unit)}<option>{unit}</option>{/each}
          </select>
        {:else}
          <input class="input flex-1" maxlength="20" placeholder="Optional, such as glasses" bind:value={measure.unit} />
        {/if}
      </label>
    {/each}
  </fieldset>

  {#if original?.archived}
    <p class="text-muted">This activity is archived. Restore it to change its schedule.</p>
  {:else}
    <fieldset>
      <legend class="label">Schedule</legend>
      <div class="flex flex-wrap gap-2">
        {#each schedules as option (option.kind)}
          <label class="chip">
            <input class="sr-only" type="radio" name="schedule" value={option.kind} bind:group={rule.kind} />{option.label}
          </label>
        {/each}
      </div>

      {#if rule.kind === 'weekdays'}
        <fieldset class="mt-4">
          <legend class="label">Days</legend>
          <div class="flex flex-wrap gap-2">
            {#each WEEKDAYS as label, i (label)}
              <label class="chip">
                <input class="sr-only" type="checkbox" value={i + 1} bind:group={rule.days} />{label}
              </label>
            {/each}
          </div>
        </fieldset>
      {:else if rule.kind === 'weekly-target'}
        <label class="mt-4 block w-40">
          <span class="label">Sessions per week</span>
          <input class="input" type="number" min="1" max="50" inputmode="numeric" bind:value={rule.target} />
        </label>
      {/if}

      {#if rule.kind === 'daily' || rule.kind === 'weekdays'}
        <div class="mt-4 grid grid-cols-2 gap-3">
          <label class="block">
            <span class="label">Time <span class="font-normal text-muted">(optional)</span></span>
            <input class="input" type="time" bind:value={rule.time} />
          </label>
          {#if rule.time}
            <label class="block">
              <span class="label">Overdue after</span>
              <select class="input" bind:value={rule.windowMinutes}>
                {#each windows as [minutes, label] (minutes)}<option value={minutes}>{label}</option>{/each}
              </select>
            </label>
          {/if}
        </div>
        {#if rule.time}
          <label class="mt-3 block">
            <span class="label">Reminder</span>
            <select class="input" bind:value={remindBefore}>
              <option value={null}>None</option>
              {#each REMINDER_OPTIONS as [minutes, label] (minutes)}<option value={minutes}>{label}</option>{/each}
            </select>
          </label>
          {#if remindBefore !== null && !notifier.enabled}
            <p class="mt-2 text-sm text-muted">
              Reminders appear inside the app. To also get them while it’s in the background, turn on notifications in
              <a class="font-medium text-accent underline" href="#/settings">Settings</a> after saving.
            </p>
          {/if}
        {/if}
      {/if}
      {#if original}
        <p class="mt-3 text-sm text-muted">Schedule changes apply from today. Earlier days stay as they were.</p>
      {/if}
    </fieldset>
  {/if}

  <p role="alert" class="text-sm font-medium text-danger empty:hidden">{error}</p>

  <div class="flex gap-3">
    <button class="btn btn-primary" disabled={saving}>{original ? 'Save changes' : 'Add activity'}</button>
    <a class="btn" href={`#${back}`}>Cancel</a>
  </div>
</form>
