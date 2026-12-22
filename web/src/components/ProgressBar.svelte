<script lang="ts">
  let { percent }: { percent: number } = $props();
</script>

<!-- The numbers beside it say the same thing in words. -->
<span
  class="mt-2 block h-2 overflow-hidden rounded-full bg-[color-mix(in_oklab,var(--accent)_16%,var(--surface))]"
  aria-hidden="true"
>
  <span class="block h-full rounded-full bg-accent transition-[width]" style:width={`${percent}%`}></span>
</span>
