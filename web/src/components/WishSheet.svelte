<script lang="ts">
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import ImagePlus from '@lucide/svelte/icons/image-plus';
  import { untrack } from 'svelte';
  import { store } from '../lib/store.svelte';
  import type { WishPriority, WishStatus } from '../lib/types';
  import { attempt, keepStorage, ui } from '../lib/ui.svelte';
  import { parseLink, PRIORITIES, shrinkImage, STATUSES, type WishView } from '../lib/wishlist';
  import Sheet from './Sheet.svelte';

  let { view, years, onclose }: { view: WishView; years: number[]; onclose: (id: string) => void } = $props();

  // Mounted fresh for each item.
  const original = untrack(() => view);
  const { item } = original;
  let title = $state(item.title);
  let status = $state<WishStatus>(item.status);
  let priority = $state<WishPriority>(item.priority);
  let estimatedCost = $state(item.estimatedCost);
  let actualCost = $state(item.actualCost);
  let purchasedOn = $state(item.purchasedOn ?? store.today);
  let onYears = $state([...original.years]);
  let category = $state(item.category);
  let link = $state(item.link);
  let description = $state(item.description);
  let image = $state(item.image);
  let error = $state('');
  let loading = $state(false);

  const categories = $derived([...new Set(store.wishes.map((w) => w.item.category).filter(Boolean))].sort());

  async function pickImage(event: Event & { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    loading = true;
    try {
      image = await shrinkImage(file);
    } catch {
      error = 'That image can’t be opened here. Try a JPEG or PNG.';
    }
    loading = false;
    input.value = '';
  }

  async function save(event: SubmitEvent, close: () => void) {
    event.preventDefault();
    if (loading) return;
    const url = parseLink(link);
    const costs = [estimatedCost, actualCost].filter((c) => c !== null && c !== undefined);
    if (!title.trim()) error = 'Give the item a name.';
    else if (costs.some((c) => !Number.isFinite(c) || c! < 0)) error = 'A cost can’t be negative.';
    else if (link.trim() && !url) error = 'That link doesn’t look like a web address.';
    else if (status === 'purchased' && !purchasedOn) error = 'Choose the purchase date.';
    else error = '';
    if (error) return;
    const saved = await attempt(() =>
      store.saveWish(
        item,
        {
          title,
          status,
          priority,
          estimatedCost: estimatedCost ?? null,
          actualCost: actualCost ?? null,
          purchasedOn,
          category,
          link: url ?? '',
          description,
          image,
        },
        $state.snapshot(onYears),
        original.years,
      ),
    );
    if (!saved) return;
    keepStorage();
    close();
    ui.say('Changes saved');
  }
  function remove(close: () => void) {
    // The latest version, in case it changed while this was open.
    const current = store.wish(item.id) ?? original;
    close();
    attempt(async () => {
      await store.deleteWish(current);
      ui.say(`${current.item.title} deleted`, [
        { label: 'Undo', run: () => attempt(() => store.restoreWish(current)) },
      ]);
    });
  }
</script>

<Sheet title={item.title} onclose={() => onclose(item.id)}>
  {#snippet children(close)}
    <form class="space-y-4" onsubmit={(e) => save(e, close)} oninput={() => (error = '')} novalidate>
      <label class="block">
        <span class="label">Name</span>
        <input class="input" maxlength="120" autocomplete="off" bind:value={title} />
      </label>

      <fieldset>
        <legend class="label">Status</legend>
        <div class="flex flex-wrap gap-2">
          {#each Object.entries(STATUSES) as [value, label] (value)}
            <label class="chip"><input class="sr-only" type="radio" {value} bind:group={status} />{label}</label>
          {/each}
        </div>
      </fieldset>

      {#if status === 'purchased'}
        <div class="grid grid-cols-2 gap-3">
          <label class="block">
            <span class="label">Paid <span class="font-normal text-muted">(RM, optional)</span></span>
            <input class="input tabular-nums" type="number" min="0" step="0.01" inputmode="decimal" bind:value={actualCost} />
          </label>
          <label class="block">
            <span class="label">Bought on</span>
            <input class="input" type="date" bind:value={purchasedOn} />
          </label>
        </div>
      {/if}

      <fieldset>
        <legend class="label">Priority</legend>
        <div class="flex flex-wrap gap-2">
          {#each Object.entries(PRIORITIES) as [value, label] (value)}
            <label class="chip"><input class="sr-only" type="radio" {value} bind:group={priority} />{label}</label>
          {/each}
        </div>
      </fieldset>

      <fieldset>
        <legend class="label">Years</legend>
        <div class="flex flex-wrap gap-2">
          {#each years as year (year)}
            <label class="chip tabular-nums"
              ><input class="sr-only" type="checkbox" value={year} bind:group={onYears} />{year}</label
            >
          {/each}
        </div>
      </fieldset>

      <div class="grid grid-cols-2 gap-3">
        <label class="block">
          <span class="label">Estimated <span class="font-normal text-muted">(RM)</span></span>
          <input class="input tabular-nums" type="number" min="0" step="0.01" inputmode="decimal" bind:value={estimatedCost} />
        </label>
        <label class="block">
          <span class="label">Category</span>
          <input class="input" maxlength="40" list="wish-categories" bind:value={category} />
          <datalist id="wish-categories">{#each categories as c (c)}<option value={c}></option>{/each}</datalist>
        </label>
      </div>

      <div>
        <label class="label" for="wish-link">Link</label>
        <div class="flex items-center gap-1">
          <input id="wish-link" class="input" type="url" autocapitalize="off" bind:value={link} />
          {#if parseLink(link)}
            <a class="btn-icon" href={parseLink(link)} target="_blank" rel="noopener noreferrer" aria-label="Open link in a new tab"
              ><ExternalLink size={20} aria-hidden="true" /></a
            >
          {/if}
        </div>
      </div>

      <label class="block">
        <span class="label">Description</span>
        <textarea class="input" rows="2" bind:value={description}></textarea>
      </label>

      <div>
        {#if image}<img src={image} alt={title} class="mb-2 max-h-56 rounded-lg" />{/if}
        <div class="flex flex-wrap items-center gap-2">
          <label class="btn focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent">
            <ImagePlus size={18} aria-hidden="true" />{loading ? 'Loading…' : image ? 'Change photo' : 'Add photo'}
            <input class="sr-only" type="file" accept="image/*" onchange={pickImage} />
          </label>
          {#if image}<button type="button" class="btn-text" onclick={() => (image = '')}>Remove photo</button>{/if}
        </div>
      </div>

      <p role="alert" class="text-sm font-medium text-danger empty:hidden">{error}</p>
      <button class="btn btn-primary w-full" disabled={loading}>Save changes</button>
      <button type="button" class="btn-text text-danger" onclick={() => remove(close)}>Delete item</button>
    </form>
  {/snippet}
</Sheet>
