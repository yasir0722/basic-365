<script lang="ts">
  // Goals and Wishlist share one tab in the main menu. These titles switch between them.
  let { current }: { current: 'Goals' | 'Wishlist' } = $props();
</script>

<h1 class="sr-only">{current}</h1>
<nav aria-label="Plans" class="flex gap-5">
  {#each [['Goals', '#/goals'], ['Wishlist', '#/wishlist']] as [label, href] (href)}
    <a
      {href}
      aria-current={label === current ? 'page' : undefined}
      class="grid min-h-11 items-center border-b-2 border-transparent text-2xl font-semibold tracking-tight text-muted hover:text-ink aria-[current]:border-accent aria-[current]:text-ink"
      >{label}</a
    >
  {/each}
</nav>
