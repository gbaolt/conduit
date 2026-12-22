import type * as NeonRealtime from '@neon/realtime/client';
import { ORPCError } from '@orpc/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as Orpc from '@/lib/orpc';

import { openRawLiveStream, utcTimestamp } from '../live';

const { sealMock, subscribeMock } = vi.hoisted(() => ({
  sealMock: vi.fn(),
  subscribeMock: vi.fn(),
}));

vi.mock('@/lib/orpc', async (importOriginal) => ({
  ...(await importOriginal<typeof Orpc>()),
  client: { realtime: { seal: sealMock } },
}));

vi.mock('@neon/realtime/client', async (importOriginal) => {
  const actual = await importOriginal<typeof NeonRealtime>();
  return {
    ...actual,
    createRealtimeClient: () => ({
      subscribe: subscribeMock,
      close: vi.fn(),
    }),
  };
});

describe('utcTimestamp', () => {
  it.each([
    ['2026-11-07 12:30:45.123', '2026-11-07T12:30:45.123Z'],
    ['2026-11-07 12:30:45.123456', '2026-11-07T12:30:45.123Z'],
    ['2026-11-07 12:30:45', '2026-11-07T12:30:45.000Z'],
  ])('reads %s as UTC', (text, iso) => {
    expect(utcTimestamp(text).toISOString()).toBe(iso);
  });
});

describe('openRawLiveStream', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sealMock.mockReset();
    subscribeMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const open = () => {
    const onStatus = vi.fn();
    const onRefused = vi.fn();
    const stop = openRawLiveStream({
      stream: { kind: 'canvasAwareness', canvasId: 'c1', since: new Date(0) },
      onStatus,
      onUpdate: vi.fn(),
      onRefused,
    });
    return { onStatus, onRefused, stop };
  };

  it.each([
    ['REALTIME_UNAVAILABLE', 'REALTIME_UNAVAILABLE'],
    ['NOT_FOUND', 'NOT_FOUND'],
  ])(
    'reports a seal refused with %s and stops asking',
    async (code, expectedRefusal) => {
      sealMock.mockRejectedValue(new ORPCError(code));
      const { onStatus, onRefused, stop } = open();
      await vi.advanceTimersByTimeAsync(120_000);

      expect(sealMock).toHaveBeenCalledTimes(1);
      expect(onRefused).toHaveBeenCalledWith(expectedRefusal);
      expect(onStatus).toHaveBeenLastCalledWith('offline');
      stop();
    }
  );

  it('stops permanently on NOT_FOUND even without an onRefused callback', async () => {
    sealMock.mockRejectedValue(new ORPCError('NOT_FOUND'));
    const onStatus = vi.fn();
    const stop = openRawLiveStream({
      stream: { kind: 'conversation', roomId: 'r1', since: new Date(0) },
      onStatus,
      onUpdate: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(120_000);

    expect(sealMock).toHaveBeenCalledTimes(1);
    expect(onStatus).toHaveBeenLastCalledWith('offline');
    stop();
  });

  it('stops permanently when capability refresh is refused with NOT_FOUND', async () => {
    const unsubscribe = vi.fn();
    subscribeMock.mockReturnValue({
      getState: () => ({ status: 'live', error: undefined }),
      onStateChange: () => () => undefined,
      onUpdate: () => () => undefined,
      awaitTxId: async () => undefined,
      renew: async () => undefined,
      unsubscribe,
    });

    sealMock
      .mockResolvedValueOnce({
        capability: 'cap-1',
        queryFingerprint: 'fp-1',
        expiresAt: Date.now() + 5_000,
        url: 'wss://realtime.test',
      })
      .mockRejectedValue(new ORPCError('NOT_FOUND'));

    const { onStatus, onRefused, stop } = open();
    await vi.advanceTimersByTimeAsync(120_000);

    expect(sealMock).toHaveBeenCalledTimes(2);
    expect(onRefused).toHaveBeenCalledExactlyOnceWith('NOT_FOUND');
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(onStatus).toHaveBeenLastCalledWith('offline');
    stop();
  });

  it('retries a seal refused with FORBIDDEN instead of stopping', async () => {
    sealMock.mockRejectedValue(new ORPCError('FORBIDDEN'));
    const { onRefused, stop } = open();
    await vi.advanceTimersByTimeAsync(1000 + 2000);

    expect(sealMock).toHaveBeenCalledTimes(3);
    expect(onRefused).not.toHaveBeenCalled();
    stop();
  });

  it('reconnects as soon as the browser is back online', async () => {
    vi.stubGlobal('window', new EventTarget());
    sealMock.mockRejectedValue(new Error('network down'));
    const { stop } = open();
    await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000 + 8000);
    expect(sealMock).toHaveBeenCalledTimes(5);

    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(sealMock).toHaveBeenCalledTimes(6);
    stop();
    vi.unstubAllGlobals();
  });

  it('retries a seal that failed for any other reason', async () => {
    sealMock.mockRejectedValue(new Error('network down'));
    const { onStatus, onRefused, stop } = open();
    await vi.advanceTimersByTimeAsync(1000);

    expect(sealMock).toHaveBeenCalledTimes(2);
    expect(onRefused).not.toHaveBeenCalled();
    expect(onStatus).toHaveBeenLastCalledWith('offline');
    stop();
  });
});
