import { createRealtimeClient } from '@neon/realtime/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { realtimeSocketFactory } from '../realtime-socket';

/** A browser socket that stays unanswered until the test opens it. */
class FakeSocket extends EventTarget {
  static all: FakeSocket[] = [];
  static readonly CONNECTING = 0;
  readonly startedAt = Date.now();
  readyState = 0;
  send = vi.fn();

  constructor() {
    super();
    FakeSocket.all.push(this);
  }

  open() {
    this.readyState = 1;
    this.dispatchEvent(new Event('open'));
  }

  close() {
    if (this.readyState >= 2) return;
    this.readyState = 3;
    this.dispatchEvent(new Event('close'));
  }
}

/** The client checks this part of a sealed query before it connects. */
const header = btoa(
  JSON.stringify({ alg: 'dir', enc: 'A256GCM', v: 2 })
).replace(/=+$/, '');

const sockets = () => FakeSocket.all;

describe('realtimeSocketFactory', () => {
  let client: ReturnType<typeof createRealtimeClient>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', FakeSocket);
    FakeSocket.all = [];
    client = createRealtimeClient({
      url: 'wss://realtime.test',
      webSocketFactory: realtimeSocketFactory(),
    });
    client.subscribe({
      capability: `${header}..iv.sealed.tag`,
      queryFingerprint: '0'.repeat(64),
      expiresAt: Date.now() + 3_600_000,
    });
  });

  afterEach(() => {
    client.close();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('connects again within 6 seconds when the first connection is never answered', async () => {
    expect(sockets()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(6000);

    expect(sockets()).toHaveLength(2);
    expect(sockets()[0]?.readyState).toBe(3);
  });

  it('keeps a connection that opened', async () => {
    await vi.advanceTimersByTimeAsync(3000);
    sockets()[0]?.open();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(sockets()).toHaveLength(1);
    expect(sockets()[0]?.readyState).toBe(1);
  });

  it('waits longer each time, so a network that needs 15 seconds still connects', async () => {
    for (let second = 0; second < 120; second += 1) {
      await vi.advanceTimersByTimeAsync(1000);
      const waiting = sockets().at(-1);
      if (waiting?.readyState === 0 && Date.now() - waiting.startedAt >= 15_000)
        return;
    }
    expect.unreachable('no connection was given 15 seconds');
  });
});
