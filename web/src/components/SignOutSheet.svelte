<script lang="ts">
  import { onMount } from 'svelte';
  import { account } from '../lib/account.svelte';
  import { ApiError } from '../lib/api';
  import { ui } from '../lib/ui.svelte';
  import Sheet from './Sheet.svelte';

  let { onclose }: { onclose: () => void } = $props();
  let error = $state('');
  let working = $state(true);

  // Send the last changes first, so removing the data here loses nothing.
  onMount(() => account.sync(true).finally(() => (working = false)));

  async function leave(erase: boolean, close: () => void) {
    working = true;
    error = '';
    try {
      await account.signOut(erase);
      close();
      ui.say(erase ? 'Signed out. Your data was removed from this device.' : 'Signed out. Your data is still on this device.');
    } catch (problem) {
      if (!(problem instanceof ApiError)) console.error(problem);
      error = problem instanceof ApiError ? problem.message : 'Something went wrong. Try again.';
    }
    working = false;
  }
</script>

<Sheet title="Sign out" {onclose}>
  {#snippet children(close)}
    {#if account.waiting > 0 && !working}
      <p class="font-medium text-warn">
        {account.waiting} {account.waiting === 1 ? 'change hasn’t' : 'changes haven’t'} reached your account yet. Removing the
        data now would lose {account.waiting === 1 ? 'it' : 'them'}.
      </p>
    {:else}
      <p class="text-muted">Remove your data from this device if other people use it. It stays in your account.</p>
    {/if}
    <p role="alert" class="mt-3 text-sm font-medium text-danger empty:hidden">{error}</p>
    <div class="mt-4 space-y-2">
      <button class="btn w-full" disabled={working} onclick={() => leave(false, close)}>Sign out and keep the data here</button>
      <button class="btn w-full text-danger" disabled={working} onclick={() => leave(true, close)}
        >Sign out and remove the data here</button
      >
    </div>
  {/snippet}
</Sheet>
