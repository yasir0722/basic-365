<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { account } from '../lib/account.svelte';
  import { api, ApiError } from '../lib/api';
  import { keepStorage, ui } from '../lib/ui.svelte';

  /** Set when a known account has to sign in again. */
  let { email: known = '' }: { email?: string } = $props();

  let joining = $state(untrack(() => !known));
  let email = $state(untrack(() => known));
  let password = $state('');
  let error = $state('');
  let working = $state(false);
  let google = $state(false);

  onMount(() => {
    api<{ google: boolean }>('GET', '/auth/config').then(
      (config) => (google = config.google),
      (problem: ApiError) => (error = problem.message),
    );
  });

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    error = '';
    working = true;
    try {
      await (joining ? account.register(email, password) : account.signIn(email, password));
      keepStorage();
      ui.say(joining ? 'Account created' : 'Signed in');
    } catch (problem) {
      if (!(problem instanceof ApiError)) console.error(problem);
      error = problem instanceof ApiError ? problem.message : 'Something went wrong. Try again.';
    }
    working = false;
  }
</script>

<div class="mt-5 max-w-sm">
  {#if !known}
    <div class="mb-4 flex gap-2" role="group" aria-label="New or existing account">
      <button class="chip" aria-pressed={joining} onclick={() => (joining = true)}>Create account</button>
      <button class="chip" aria-pressed={!joining} onclick={() => (joining = false)}>Sign in</button>
    </div>
  {/if}
  <form class="space-y-4" onsubmit={submit}>
    <label class="block">
      <span class="label">Email</span>
      <input class="input" type="email" name="email" autocomplete="username" autocapitalize="off" required bind:value={email} />
    </label>
    <label class="block">
      <span class="label"
        >Password {#if joining}<span class="font-normal text-muted">(10 characters or more)</span>{/if}</span
      >
      <input
        class="input"
        type="password"
        name="password"
        autocomplete={joining ? 'new-password' : 'current-password'}
        minlength={joining ? 10 : undefined}
        required
        bind:value={password}
      />
    </label>
    {#if joining}
      <p class="text-sm text-muted">
        Keep your password safe. It can’t be reset by email yet.
      </p>
    {/if}
    <p role="alert" class="text-sm font-medium text-danger empty:hidden">{error}</p>
    <button class="btn btn-primary w-full" disabled={working}
      >{working ? 'One moment…' : joining ? 'Create account' : 'Sign in'}</button
    >
  </form>
  {#if google}
    <a class="btn mt-3 w-full" href="/api/v1/auth/google">Continue with Google</a>
  {/if}
</div>
