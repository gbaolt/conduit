import type { RealtimeClientOptions } from '@neon/realtime/client';

type SocketFactory = NonNullable<RealtimeClientOptions['webSocketFactory']>;

const CONNECT_LIMIT_MS = 4000;
const LONGEST_CONNECT_LIMIT_MS = 30_000;

/**
 * Opens the sockets of one realtime client and gives up on a connection that nobody answers. The client connects again
 * once a socket closes, but it sets no limit of its own, so it would wait for the operating system's, 21 seconds on
 * Windows. Each miss in a row doubles the limit, so a slow network still gets through.
 */
export function realtimeSocketFactory(): SocketFactory {
  let misses = 0;

  return (url, protocols) => {
    const socket = new WebSocket(url, protocols);
    const limit = setTimeout(
      () => {
        misses += 1;
        socket.close();
      },
      Math.min(LONGEST_CONNECT_LIMIT_MS, CONNECT_LIMIT_MS * 2 ** misses)
    );
    socket.addEventListener('open', () => {
      clearTimeout(limit);
      misses = 0;
    });
    socket.addEventListener('close', () => clearTimeout(limit));
    return socket;
  };
}
