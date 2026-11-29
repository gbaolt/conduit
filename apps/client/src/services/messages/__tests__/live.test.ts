import { ORPCError } from '@orpc/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as Orpc from '@/lib/orpc';

import { openRawLiveStream, utcTimestamp } from '../live';

const { sealMock } = vi.hoisted(() => ({ sealMock: vi.fn() }));

vi.mock('@/lib/orpc', async (importOriginal) => ({
  ...(await importOriginal<typeof Orpc>()),
  client: { realtime: { seal: sealMock } },
}));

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
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const open = () => {
    const onStatus = vi.fn();
    const onRefused = vi.fn();
    const stop = openRawLiveStream({
      stream: { kind: 'canvasAwareness', canvasId: 'c1' },
      onStatus,
      onUpdate: vi.fn(),
      onRefused,
    });
    return { onStatus, onRefused, stop };
  };

  it.each(['REALTIME_UNAVAILABLE', 'NOT_FOUND'])(
    'reports a seal refused with %s and stops asking',
    async (code) => {
      sealMock.mockRejectedValue(new ORPCError(code));
      const { onStatus, onRefused, stop } = open();
      await vi.advanceTimersByTimeAsync(120_000);

      expect(sealMock).toHaveBeenCalledTimes(1);
      expect(onRefused).toHaveBeenCalledWith(code);
      expect(onStatus).toHaveBeenLastCalledWith('offline');
      stop();
    }
  );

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
