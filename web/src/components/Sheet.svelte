<script lang="ts">
  import X from '@lucide/svelte/icons/x';
  import { onMount, type Snippet } from 'svelte';
  import { ui } from '../lib/ui.svelte';

  interface Props {
    title: string;
    onclose: () => void;
    /** Call `close` to dismiss the sheet. */
    children: Snippet<[close: () => void]>;
  }
  let { title, onclose, children }: Props = $props();

  let dialog: HTMLDialogElement;
  let touched = false;
  onMount(() => dialog.showModal());
</script>

<dialog
  bind:this={dialog}
  class="sheet"
  aria-label={title}
  {onclose}
  oninput={() => (touched = true)}
  onclick={(e) => {
    // Tapping outside closes, unless that would lose something typed.
    if (e.target === dialog && !touched) dialog.close();
  }}
>
  <header class="mb-4 flex items-start justify-between gap-3">
    <h2 class="text-xl font-semibold break-words">{title}</h2>
    <button type="button" class="btn-icon -mt-2 -mr-2" aria-label="Close" onclick={() => dialog.close()}
      ><X size={20} aria-hidden="true" /></button
    >
  </header>
  {@render children(() => dialog.close())}
  {#if ui.toast?.problem}
    <p role="alert" class="sticky bottom-0 mt-4 rounded-xl bg-ink px-4 py-3 text-[15px] text-bg">{ui.toast.text}</p>
  {/if}
</dialog>
