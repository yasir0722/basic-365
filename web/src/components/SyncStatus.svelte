<script lang="ts">
  import { account } from '../lib/account.svelte';
  import { timeKey } from '../lib/dates';

  const text = $derived.by(() => {
    if (account.state === 'signed-out') return 'Signed out. Changes stay on this device until you sign in again.';
    if (account.state === 'syncing') return account.verified ? 'Syncing…' : 'Adding what’s on this device to your account…';
    const left = `${account.waiting} ${account.waiting === 1 ? 'change' : 'changes'}`;
    if (account.full) return `Your account is full, so ${left} can’t be backed up. Removing wishlist photos frees the most space.`;
    if (account.refused) return `${left} couldn’t be backed up. They’re safe on this device.`;
    if (account.state === 'offline') return `Offline. ${account.waiting ? `${left} will sync` : 'Syncing continues'} when you’re connected.`;
    if (account.state === 'error') return 'Syncing didn’t work. It will be tried again in a minute.';
    if (account.waiting) return `${left} waiting to sync`;
    return account.syncedAt ? `Up to date at ${timeKey(account.syncedAt)}` : 'Up to date';
  });
</script>

<div class="mt-3 flex flex-wrap items-center gap-x-2">
  <p role="status" class={account.refused || account.state === 'signed-out' ? 'text-warn' : 'text-muted'}>{text}</p>
  {#if account.state !== 'syncing' && account.state !== 'signed-out'}
    <button class="btn-text" onclick={() => account.sync(true)}>Sync now</button>
  {/if}
</div>
