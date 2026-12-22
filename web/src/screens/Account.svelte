<script lang="ts">
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import SignIn from '../components/SignIn.svelte';
  import SignOutSheet from '../components/SignOutSheet.svelte';
  import SyncStatus from '../components/SyncStatus.svelte';
  import { account } from '../lib/account.svelte';
  import { ApiError } from '../lib/api';
  import { describeConflict } from '../lib/conflicts';
  import { store } from '../lib/store.svelte';
  import { attempt, ui } from '../lib/ui.svelte';

  const user = $derived(account.user);
  let leaving = $state(false);
  let current = $state('');
  let next = $state('');
  let proof = $state('');
  let passwordError = $state('');
  let deleteError = $state('');
  let working = $state(false);

  /** Runs a request, returning the message to show if it fails. */
  async function request(work: () => Promise<unknown>): Promise<string> {
    working = true;
    try {
      await work();
      return '';
    } catch (error) {
      if (!(error instanceof ApiError)) console.error(error);
      return error instanceof ApiError ? error.message : 'Something went wrong. Try again.';
    } finally {
      working = false;
    }
  }
  async function changePassword(event: SubmitEvent) {
    event.preventDefault();
    passwordError = await request(() => account.changePassword(current, next));
    if (passwordError) return;
    current = next = '';
    ui.say('Password changed. Other devices were signed out.');
  }
  async function signOutOthers() {
    let count = 0;
    const error = await request(async () => (count = (await account.signOutOthers()).signedOut));
    ui.say(error || (count ? `${count} other ${count === 1 ? 'device' : 'devices'} signed out` : 'No other devices were signed in'));
  }
  async function deleteAccount(event: SubmitEvent) {
    event.preventDefault();
    deleteError = await request(() => account.deleteAccount(user!.hasPassword ? { password: proof } : { email: proof }));
    if (deleteError) return;
    proof = '';
    ui.say('Account deleted. Your data is still on this device.');
  }
</script>

<a class="btn-text -ml-2" href="#/settings"><ArrowLeft size={18} aria-hidden="true" />Settings</a>
<h1 class="mt-2 text-2xl font-semibold tracking-tight">Account</h1>

{#if !user}
  <p class="mt-2 text-muted">
    Optional. An account backs up what’s on this device and keeps your other devices up to date. Everything already here
    is added to it.
  </p>
  <SignIn />
{:else}
  <p class="mt-1 break-words text-muted">{user.email}</p>

  {#if account.state === 'signed-out'}
    <p class="mt-5 font-medium">You’ve been signed out on this device</p>
    <p class="mt-1 text-muted">Your data is still here. Sign in again to keep it in sync.</p>
    <SignIn email={user.email} />
    <button class="btn-text mt-4 -ml-2" onclick={() => attempt(account.disconnect)}
      >Stop using this account here, and keep the data</button
    >
  {:else}
    <SyncStatus />

    {#if account.conflicts.length}
      <section class="mt-8">
        <h2 class="heading">Changed on two devices</h2>
        <p class="mt-1 text-muted">The newer version is in use. Nothing is lost until you choose.</p>
        <ul class="mt-3 space-y-3">
          {#each account.conflicts as conflict (conflict.key)}
            {const { title, differences } = $derived(describeConflict(conflict.table, conflict.current, conflict.other, store))}
            <li class="panel p-4">
              <h3 class="font-medium break-words">{title}</h3>
              <dl class="mt-2 space-y-2 text-[15px]">
                {#each differences as d (d.label)}
                  <div>
                    <dt class="text-sm text-muted">{d.label}</dt>
                    <dd class="grid grid-cols-2 gap-3 break-words">
                      <span><span class="block text-xs text-muted">In use</span>{d.current}</span>
                      <span><span class="block text-xs text-muted">Other version</span>{d.other}</span>
                    </dd>
                  </div>
                {/each}
              </dl>
              <div class="mt-3 flex flex-wrap gap-2">
                <button class="btn" onclick={() => attempt(() => account.settle(conflict, false))}>Keep what’s in use</button>
                <button class="btn" onclick={() => attempt(() => account.settle(conflict, true))}>Use the other</button>
              </div>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    <section class="mt-8">
      <h2 class="heading">Devices</h2>
      <div class="mt-3 flex flex-wrap gap-2">
        <button class="btn" onclick={() => (leaving = true)}>Sign out</button>
        <button class="btn" disabled={working} onclick={signOutOthers}>Sign out other devices</button>
      </div>
    </section>

    {#if user.hasPassword}
      <details class="mt-8">
        <summary class="heading min-h-11 content-center">Change password</summary>
        <form class="mt-2 max-w-sm space-y-4" onsubmit={changePassword}>
          <input type="hidden" name="username" autocomplete="username" value={user.email} />
          <label class="block">
            <span class="label">Current password</span>
            <input class="input" type="password" autocomplete="current-password" required bind:value={current} />
          </label>
          <label class="block">
            <span class="label">New password <span class="font-normal text-muted">(10 characters or more)</span></span>
            <input class="input" type="password" autocomplete="new-password" minlength="10" required bind:value={next} />
          </label>
          <p role="alert" class="text-sm font-medium text-danger empty:hidden">{passwordError}</p>
          <button class="btn" disabled={working}>Change password</button>
        </form>
      </details>
    {/if}

    <details class="mt-4">
      <summary class="heading min-h-11 content-center">Delete account</summary>
      <p class="mt-1 text-muted">
        Permanently removes your account and everything stored on the server. Your data stays on this device, and on any
        other device that has it.
      </p>
      <form class="mt-3 max-w-sm space-y-4" onsubmit={deleteAccount}>
        <label class="block">
          <span class="label">{user.hasPassword ? 'Your password' : `Type ${user.email} to confirm`}</span>
          <input
            class="input"
            type={user.hasPassword ? 'password' : 'email'}
            autocomplete={user.hasPassword ? 'current-password' : 'off'}
            required
            bind:value={proof}
          />
        </label>
        <p role="alert" class="text-sm font-medium text-danger empty:hidden">{deleteError}</p>
        <button class="btn text-danger" disabled={working}>Delete my account</button>
      </form>
    </details>
  {/if}
{/if}

{#if leaving}<SignOutSheet onclose={() => (leaving = false)} />{/if}
