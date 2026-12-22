<script lang="ts">
  import { addDays, formatDate } from '../lib/dates';
  import { goalAmount, type GoalProgress } from '../lib/goals';
  import { formatNumber } from '../lib/measures';
  import { store } from '../lib/store.svelte';
  import type { DateKey, Goal } from '../lib/types';

  let { goal, progress }: { goal: Goal; progress: GoalProgress } = $props();

  const HEIGHT = 200;
  const TOP = 22;
  const BOTTOM = 24;
  const LEFT = 44;
  const RIGHT = 10;

  let width = $state(0);
  let hover = $state<number | null>(null);

  const habit = $derived(goal.kind === 'habit');
  const plotWidth = $derived(Math.max(0, width - LEFT - RIGHT));
  const day = (key: DateKey) => Date.parse(key) / 86_400_000;
  const short = (key: DateKey) => formatDate(key, { day: 'numeric', month: 'short' });
  const long = (key: DateKey) => formatDate(key, { day: 'numeric', month: 'short', year: 'numeric' });

  const weeks = $derived(progress.weeks.slice(-Math.max(6, Math.floor(plotWidth / 14))));
  // Only the last value of each day is drawn; the records themselves are listed elsewhere.
  const points = $derived.by(() => {
    const byDay = new Map(progress.series.map((p) => [p.date, p.value]));
    return [...byDay].map(([date, value]) => ({ date, value })).sort((a, b) => a.date.localeCompare(b.date));
  });

  const range = $derived.by(() => {
    const values = habit ? weeks.map((w) => w.done) : points.map((p) => p.value);
    if (goal.kind === 'latest' && goal.baseline !== null) values.push(goal.baseline);
    values.push(goal.target);
    // Counts and totals start at zero. A weight would be a flat line if it did.
    const low = goal.kind === 'latest' ? Math.min(...values) : 0;
    const high = Math.max(...values);
    const rough = (high - low || 1) / 3;
    const magnitude = 10 ** Math.floor(Math.log10(rough));
    let step = [1, 2, 5, 10].map((n) => n * magnitude).find((n) => n >= rough)!;
    if (habit || goal.kind === 'milestone') step = Math.max(1, Math.round(step));
    const min = Math.floor(low / step) * step;
    const max = Math.ceil(high / step) * step;
    const ticks = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => min + i * step);
    return { min, max, ticks };
  });
  const y = (value: number) =>
    TOP + (1 - (value - range.min) / (range.max - range.min || 1)) * (HEIGHT - TOP - BOTTOM);

  const first = $derived(points.length && points[0].date < goal.startsOn ? points[0].date : goal.startsOn);
  const last = $derived(
    [points.at(-1)?.date ?? first, goal.endsOn && goal.endsOn < store.today ? goal.endsOn : store.today]
      .sort()
      .at(-1)!,
  );
  const x = (key: DateKey) => LEFT + ((day(key) - day(first)) / Math.max(1, day(last) - day(first))) * plotWidth;

  const path = $derived.by(() => {
    const start = goal.kind === 'latest' ? goal.baseline : 0;
    const from = start === null || points[0]?.date === first ? [] : [{ date: first, value: start }];
    // Totals and bests jump when something is recorded and hold until the next time.
    return [...from, ...points]
      .map((p, i) =>
        i === 0
          ? `M${x(p.date)},${y(p.value)}`
          : goal.kind === 'latest'
            ? `L${x(p.date)},${y(p.value)}`
            : `H${x(p.date)}V${y(p.value)}`,
      )
      .join('');
  });

  const slot = $derived(plotWidth / Math.max(1, weeks.length));
  const bar = $derived(Math.min(24, Math.max(3, slot - 2)));
  const barX = (i: number) => LEFT + i * slot + (slot - bar) / 2;
  function barPath(i: number, value: number) {
    const [left, top, base] = [barX(i), y(value), y(0)];
    const r = Math.min(4, bar / 2, base - top);
    return `M${left},${base}V${top + r}q0,${-r} ${r},${-r}h${bar - 2 * r}q${r},0 ${r},${r}V${base}Z`;
  }

  const tip = $derived.by(() => {
    if (hover === null) return null;
    if (habit) {
      const week = weeks[hover];
      return week && {
        at: barX(hover) + bar / 2,
        value: `${goalAmount(goal, week.done)} of ${goal.target}`,
        when: `${short(week.start)} – ${short(addDays(week.start, 6))}`,
      };
    }
    const point = points[hover];
    return point && { at: x(point.date), value: goalAmount(goal, point.value), when: long(point.date) };
  });

  function move(event: PointerEvent & { currentTarget: SVGSVGElement }) {
    const at = event.clientX - event.currentTarget.getBoundingClientRect().left;
    if (habit) {
      hover = Math.min(weeks.length - 1, Math.max(0, Math.floor((at - LEFT) / slot)));
      return;
    }
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(x(p.date) - at) < Math.abs(x(points[best].date) - at)) best = i;
    });
    hover = best;
  }

  const target = $derived(goal.kind === 'milestone' ? formatNumber(goal.target) : goalAmount(goal, goal.target));
  const label = $derived(
    habit
      ? `Sessions in each of the last ${weeks.length} weeks, against a target of ${goal.target}.`
      : `Progress from ${long(first)} to ${long(last)}, now ${goalAmount(goal, points.at(-1)?.value ?? 0)} against a target of ${target}.`,
  );
</script>

<div class="relative" bind:clientWidth={width}>
  {#if width}
    <svg
      {width}
      height={HEIGHT}
      role="img"
      aria-label={label}
      class="block touch-pan-y"
      onpointermove={move}
      onpointerdown={move}
      onpointerleave={() => (hover = null)}
    >
      {#each range.ticks as tick (tick)}
        <line x1={LEFT} x2={width - RIGHT} y1={y(tick)} y2={y(tick)} class="stroke-line" />
        <text x={LEFT - 8} y={y(tick) + 4} text-anchor="end" class="fill-muted text-xs tabular-nums"
          >{formatNumber(tick)}</text
        >
      {/each}

      {#if habit}
        {#each weeks as week, i (week.start)}
          {#if week.done}
            <path d={barPath(i, week.done)} class="fill-accent" opacity={hover === null || hover === i ? 1 : 0.5} />
          {/if}
        {/each}
      {/if}

      <line
        x1={LEFT}
        x2={width - RIGHT}
        y1={y(goal.target)}
        y2={y(goal.target)}
        class="stroke-muted"
        stroke-width="1.5"
        stroke-dasharray="6 4"
      />
      <text
        x={LEFT + 4}
        y={y(goal.target) - 6}
        class="fill-muted stroke-surface text-xs"
        stroke-width="3"
        paint-order="stroke">Target {target}</text
      >

      {#if !habit}
        <path d={path} fill="none" class="stroke-accent" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
        {#if points.length}
          {@render dot(hover ?? points.length - 1)}
        {/if}
      {/if}

      <text x={LEFT} y={HEIGHT - 6} class="fill-muted text-xs">{long(habit ? (weeks[0]?.start ?? goal.startsOn) : first)}</text>
      <text x={width - RIGHT} y={HEIGHT - 6} text-anchor="end" class="fill-muted text-xs"
        >{habit ? 'This week' : last === store.today ? 'Today' : long(last)}</text
      >
      {#if tip && !habit}
        <line x1={tip.at} x2={tip.at} y1={TOP} y2={HEIGHT - BOTTOM} class="stroke-field" />
        {@render dot(hover!)}
      {/if}
    </svg>
    {#if tip}
      <div
        class="pointer-events-none absolute top-0 rounded-lg bg-ink px-2.5 py-1.5 text-xs whitespace-nowrap text-bg"
        style:left={`${Math.min(width - 65, Math.max(65, tip.at))}px`}
        style:transform="translateX(-50%)"
      >
        <span class="block font-semibold">{tip.value}</span>{tip.when}
      </div>
    {/if}
  {/if}
</div>

{#snippet dot(i: number)}
  <circle cx={x(points[i].date)} cy={y(points[i].value)} r="5" class="fill-accent stroke-surface" stroke-width="2" />
{/snippet}
