import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Doc } from 'yjs';

import { createYjsOutbox, type YjsBatchResult } from '../yjs-outbox';

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', new EventTarget());
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('createYjsOutbox', () => {
  it('keeps its backoff when closed while a retry waits', async () => {
    const doc = new Doc();
    const send = vi
      .fn<() => Promise<YjsBatchResult>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) =>
            setTimeout(() => reject(new Error('offline')), 100)
          )
      )
      .mockResolvedValue('sent');
    const outbox = createYjsOutbox({
      doc,
      remoteOrigin: 'remote',
      send,
      onStatus: () => undefined,
      onSeedRejected: () => undefined,
      onRefused: () => undefined,
    });

    doc.getText('t').insert(0, 'typed');
    await vi.advanceTimersByTimeAsync(50);
    expect(send).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(10);
    outbox.close();
    expect(send).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(540);
    expect(send).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(100);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('sends a waiting retry as soon as the browser is back online', async () => {
    const doc = new Doc();
    const send = vi
      .fn<() => Promise<YjsBatchResult>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue('sent');
    createYjsOutbox({
      doc,
      remoteOrigin: 'remote',
      send,
      onStatus: () => undefined,
      onSeedRejected: () => undefined,
      onRefused: () => undefined,
    });

    doc.getText('t').insert(0, 'typed');
    await vi.advanceTimersByTimeAsync(50 + 250 + 500);
    expect(send).toHaveBeenCalledTimes(3);

    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(send).toHaveBeenCalledTimes(4);

    await vi.advanceTimersByTimeAsync(5000);
    expect(send).toHaveBeenCalledTimes(4);
  });

  it('flushes an idle edit immediately and drains pending edits as soon as the in-flight batch settles', async () => {
    const doc = new Doc();
    let resolveFirst!: (result: YjsBatchResult) => void;
    const send = vi
      .fn<() => Promise<YjsBatchResult>>()
      .mockImplementationOnce(
        () =>
          new Promise<YjsBatchResult>((resolve) => {
            resolveFirst = resolve;
          })
      )
      .mockResolvedValue('sent');
    createYjsOutbox({
      doc,
      remoteOrigin: 'remote',
      send,
      onStatus: () => undefined,
      onSeedRejected: () => undefined,
      onRefused: () => undefined,
    });

    doc.getText('t').insert(0, 'a');
    expect(send).toHaveBeenCalledTimes(1);

    doc.getText('t').insert(1, 'b');
    doc.getText('t').insert(2, 'c');
    expect(send).toHaveBeenCalledTimes(1);

    resolveFirst('sent');
    await vi.advanceTimersByTimeAsync(0);
    expect(send).toHaveBeenCalledTimes(2);
  });
});
