<script lang="ts">
  // Asks about the prayer, not about the person.
  let { jumaat = $bindable() }: { jumaat: boolean } = $props();
  const id = $props.id();
</script>

<fieldset>
  <legend class="label">On Fridays, I pray</legend>
  <div class="flex flex-wrap gap-2">
    <label class="chip"><input class="sr-only" type="radio" name={id} value={true} bind:group={jumaat} />Jumaat</label>
    <label class="chip"><input class="sr-only" type="radio" name={id} value={false} bind:group={jumaat} />Zohor</label>
  </div>
</fieldset>
