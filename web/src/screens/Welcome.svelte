<script lang="ts">
  import FridayChoice from '../components/FridayChoice.svelte';
  import { isZohor } from '../lib/names';
  import { describeMeasures } from '../lib/measures';
  import { describeRule } from '../lib/schedule';
  import { store } from '../lib/store.svelte';
  import { TEMPLATES } from '../lib/templates';
  import { attempt, keepStorage } from '../lib/ui.svelte';

  let chosen = $state<string[]>([]);
  let jumaat = $state(true);
  let saving = $state(false);

  const groups = store.categories
    .map((c) => ({ name: c.name, items: TEMPLATES.filter((t) => t.categoryId === c.id) }))
    .filter((g) => g.items.length);

  async function start() {
    saving = true;
    await attempt(() =>
      store.addTemplates(
        TEMPLATES.filter((t) => chosen.includes(t.name)).map((t) => (isZohor(t.name) ? { ...t, jumaat } : t)),
      ),
    );
    saving = false;
    keepStorage();
  }
</script>

<h1 class="text-2xl font-semibold tracking-tight">What would you like to keep track of?</h1>
<p class="mt-2 text-muted">
  Pick a few to begin with. You can change or remove them later. Everything stays on this device.
</p>
<p class="mt-2"><a class="font-medium text-accent underline underline-offset-3" href="#/account">Already have an account? Sign in</a></p>

{#each groups as group (group.name)}
  <fieldset class="mt-6">
    <legend class="heading mb-2">{group.name}</legend>
    <div class="panel divide-y divide-line">
      {#each group.items as template (template.name)}
        <label class="flex min-h-14 items-center gap-3 px-4 py-2">
          <input
            type="checkbox"
            class="size-5 shrink-0 accent-accent"
            value={template.name}
            bind:group={chosen}
          />
          <span class="flex-1">
            <span class="block font-medium">{template.name}</span>
            <span class="block text-sm text-muted"
              >{describeRule(template.rule)} · {describeMeasures(template.measures())}</span
            >
          </span>
        </label>
        {#if isZohor(template.name) && chosen.includes(template.name)}
          <div class="px-4 py-3"><FridayChoice bind:jumaat /></div>
        {/if}
      {/each}
    </div>
  </fieldset>
{/each}

<div class="mt-6 flex flex-wrap items-center gap-3">
  <button class="btn btn-primary disabled:opacity-50" disabled={!chosen.length || saving} onclick={start}>
    {chosen.length ? `Add ${chosen.length} and start` : 'Add and start'}
  </button>
  <a class="btn" href="#/activities/new">Create my own</a>
</div>
