const ignore = () => undefined;

/**
 * Sends a write with `keepalive`, so it can land after the page closes. The browser refuses a keepalive body
 * once those in flight pass 64 KB together, as a canvas save can, and fetch then rejects with a `TypeError`.
 * A refused write goes again once without keepalive. A hidden tab is usually still alive, and on a closing page
 * the retry is only cancelled. A server's rejection is not retried. The draft and read-mark writes are
 * idempotent, so a repeat is harmless.
 */
export function sendKeepalive(write: (keepalive: boolean) => Promise<unknown>) {
  write(true).catch((error: unknown) => {
    if (error instanceof TypeError) write(false).catch(ignore);
  });
}
