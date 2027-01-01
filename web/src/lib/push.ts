import { api } from './api';

// Avoids repeating what the server already knows.
let last = '';

const worker = async () => (await navigator.serviceWorker?.getRegistration()) ?? null;

function keyBytes(text: string) {
  const raw = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** The server forgets a device's reminders with its session, so a new one must be told again. */
export const forgetPush = () => void (last = '');

/** Asks the server to send this device's reminders. False if it can't. */
export async function connectPush(checkIn: string | null): Promise<boolean> {
  const manager = (await worker())?.pushManager;
  if (!manager) return false;
  const { pushKey } = await api<{ pushKey: string }>('GET', '/auth/config');
  const options = { userVisibleOnly: true, applicationServerKey: keyBytes(pushKey) };
  let subscription: PushSubscription;
  try {
    subscription = await manager.subscribe(options);
  } catch (error) {
    // Left over from a server with a different key.
    if ((error as DOMException).name !== 'InvalidStateError') throw error;
    await (await manager.getSubscription())?.unsubscribe();
    subscription = await manager.subscribe(options);
  }
  const { endpoint, keys } = subscription.toJSON();
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const body = { endpoint, keys, timezone, checkIn };
  const text = JSON.stringify(body);
  if (text !== last) await api('PUT', '/push/subscription', body);
  last = text;
  return true;
}

/** `tell` also removes it from the server, which signing out does by itself. */
export async function disconnectPush(tell = false) {
  last = '';
  const subscription = await (await worker())?.pushManager?.getSubscription();
  if (!subscription) return;
  if (tell) await api('DELETE', '/push/subscription');
  await subscription.unsubscribe();
}
