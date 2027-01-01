<script lang="ts">
  import { ui } from '../lib/ui.svelte';
</script>

<!-- An open sheet covers the usual message, so problems are repeated inside it. -->
{#if ui.toast?.inSheet}
  <p role="alert" class="sticky bottom-0 mt-4 rounded-xl bg-ink px-4 py-3 text-[15px] text-bg">{ui.toast.text}</p>
{/if}
