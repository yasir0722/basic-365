export class ApiError extends Error {
  constructor(
    /** 0 when the server could not be reached. */
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let response: Response;
  let reply: any = null;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      // Older browsers can't combine the two, and then only the time limit applies.
      signal: signal && 'any' in AbortSignal ? AbortSignal.any([signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000),
    });
    if (response.status !== 204) reply = await response.json();
  } catch {
    // Offline, or something other than our server answered.
    throw new ApiError(0, 'unreachable', 'The server can’t be reached. Check your connection and try again.');
  }
  if (!response.ok) {
    throw new ApiError(response.status, reply?.error ?? 'unknown', reply?.message ?? 'Something went wrong.');
  }
  return reply as T;
}
