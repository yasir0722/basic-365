<script lang="ts">
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import { addDays, formatDate, weekDates, WEEKDAYS } from '../lib/dates';
  import { store } from '../lib/store.svelte';
  import type { DateKey } from '../lib/types';

  let { date }: { date: DateKey } = $props();

  const days = $derived(weekDates(date).map((key) => ({ key, completion: store.completionOn(key) })));
  const href = (key: DateKey) => (key === store.today ? '#/' : `#/day/${key}`);

  const describe = ({ key, completion }: (typeof days)[number]) =>
    `${formatDate(key, { weekday: 'long', day: 'numeric', month: 'long' })}, ${
      completion ? `${completion.done} of ${completion.total} completed` : 'nothing scheduled'
    }`;
</script>

<nav aria-label="Days this week" class="-mx-2 flex items-center">
  <a class="btn-icon w-8" href={href(addDays(date, -7))} aria-label="Previous week"
    ><ChevronLeft size={20} aria-hidden="true" /></a
  >
  <ol class="grid flex-1 grid-cols-7 gap-1.5">
    {#each days as day, i (day.key)}
      {const share = $derived(day.completion ? day.completion.done / day.completion.total : 0)}
      <li>
        <a
          href={href(day.key)}
          aria-label={describe(day)}
          aria-current={day.key === date ? 'date' : undefined}
          class="group block text-center text-xs text-muted"
        >
          <span class={{ 'font-bold text-ink': day.key === store.today }}
            >{WEEKDAYS[i]}</span
          >
          <span
            class={[
              'mt-0.5 grid h-9 place-items-center rounded-lg border text-[15px] font-medium tabular-nums',
              'group-hover:border-field group-aria-[current]:border-2 group-aria-[current]:border-ink',
              day.completion ? 'border-line' : 'border-dashed border-field',
              share > 0.6 ? 'text-on-accent' : 'text-ink',
            ]}
            style:background={share
              ? `color-mix(in oklab, var(--accent) ${share > 0.6 ? 80 + share * 20 : 12 + share * 40}%, var(--surface))`
              : day.completion
                ? 'var(--surface)'
                : 'transparent'}>{Number(day.key.slice(8))}</span
          >
        </a>
      </li>
    {/each}
  </ol>
  <a class="btn-icon w-8" href={href(addDays(date, 7))} aria-label="Next week"
    ><ChevronRight size={20} aria-hidden="true" /></a
  >
</nav>
