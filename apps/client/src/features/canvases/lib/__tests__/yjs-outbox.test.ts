import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyUpdate, Doc, encodeStateAsUpdate } from 'yjs';

import {
  createYjsOutbox,
  type YjsBatch,
  type YjsBatchResult,
} from '../yjs-outbox';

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
    await vi.advanceTimersByTimeAsync(0);
    expect(send).toHaveBeenCalledTimes(1);

    doc.getText('t').insert(1, 'b');
    doc.getText('t').insert(2, 'c');
    expect(send).toHaveBeenCalledTimes(1);

    resolveFirst('sent');
    await vi.advanceTimersByTimeAsync(0);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('still sends the edits made before one that is too large to send', async () => {
    const doc = new Doc();
    const server = new Doc();
    const onRefused = vi.fn();
    createYjsOutbox({
      doc,
      remoteOrigin: 'remote',
      send: async ({ update }) => {
        await new Promise((resolve) => setTimeout(resolve, 100));
        applyUpdate(server, update);
        return 'sent';
      },
      onStatus: () => undefined,
      onSeedRejected: () => undefined,
      onRefused,
    });

    doc.getText('t').insert(0, 'a');
    await vi.advanceTimersByTimeAsync(50);
    doc.getText('t').insert(1, 'b');
    await Promise.resolve();
    doc.getMap('m').set('image', 'x'.repeat(300_000));
    await vi.advanceTimersByTimeAsync(50);
    expect(onRefused).toHaveBeenCalledTimes(1);

    doc.getText('t').insert(2, 'c');
    await vi.advanceTimersByTimeAsync(1000);
    expect(server.getText('t').toString()).toBe('ab');
    expect(server.getMap('m').size).toBe(0);
    expect(onRefused).toHaveBeenCalledTimes(1);
  });
});

describe('createYjsOutbox when the page hides', () => {
  const BASE = 'one two three';

  /** An outbox on a document the server already has, with every request it makes. */
  function setup() {
    const doc = new Doc();
    doc.getText('t').insert(0, BASE);
    const base = encodeStateAsUpdate(doc);
    const requests: (YjsBatch & {
      keepalive: boolean;
      answer: (result: YjsBatchResult) => void;
    })[] = [];
    const outbox = createYjsOutbox({
      doc,
      remoteOrigin: 'remote',
      send: (batch, { keepalive }) =>
        new Promise((answer) => requests.push({ ...batch, keepalive, answer })),
      onStatus: () => undefined,
      onSeedRejected: () => undefined,
      onRefused: () => undefined,
    });
    const text = () => doc.getText('t').toString();
    return {
      outbox,
      requests,
      text,
      type: (added: string) => doc.getText('t').insert(0, added),
      /** Takes the last word away and puts it back at the start, as a row move does. */
      moveLastWord: () =>
        doc.transact(() => {
          const at = text().lastIndexOf(' ');
          const word = text().slice(at);
          doc.getText('t').delete(at, word.length);
          doc.getText('t').insert(0, word);
        }),
      hidePage: () => window.dispatchEvent(new Event('pagehide')),
      /** What another person sees after each row, when the server stores `batches` in this order. */
      seenBy: (batches: YjsBatch[]) => {
        const peer = new Doc();
        applyUpdate(peer, base);
        return batches.map(({ update }) => {
          applyUpdate(peer, update);
          return peer.getText('t').toString();
        });
      },
    };
  }

  /** Every order of every subset, since a request can overtake another or never arrive. */
  function arrivals<T>(items: T[]): T[][] {
    return [
      [],
      ...items.flatMap((item, at) =>
        arrivals(items.filter((_, i) => i !== at)).map((rest) => [
          item,
          ...rest,
        ])
      ),
    ];
  }

  it('shows others a clean prefix of the edits, whatever the server stores first', async () => {
    const { requests, text, type, moveLastWord, hidePage, seenBy } = setup();
    const states = [BASE];
    type('a ');
    states.push(text());
    await vi.advanceTimersByTimeAsync(0);
    moveLastWord();
    states.push(text());
    hidePage();
    moveLastWord();
    states.push(text());
    hidePage();

    for (const stored of arrivals(requests)) {
      for (const seen of seenBy(stored)) expect(states).toContain(seen);
    }
    const last = requests.at(-1)!;
    expect(last.keepalive).toBe(true);
    expect(seenBy([last])).toEqual([text()]);
  });

  it('sends the edits a closing page can carry and keeps the rest for a restored one', async () => {
    const { requests, text, type, moveLastWord, hidePage, seenBy } = setup();
    const states = [BASE];
    type('a ');
    states.push(text());
    await vi.advanceTimersByTimeAsync(0);
    type('b'.repeat(200_000));
    states.push(text());
    await vi.advanceTimersByTimeAsync(0);
    type('c'.repeat(100_000));
    await vi.advanceTimersByTimeAsync(0);
    moveLastWord();
    hidePage();

    for (const stored of arrivals(requests)) {
      for (const seen of seenBy(stored)) expect(states).toContain(seen);
    }
    expect(requests.at(-1)!.keepalive).toBe(true);

    for (let i = 0; i < requests.length; i++) {
      requests[i]!.answer('sent');
      await vi.advanceTimersByTimeAsync(0);
    }
    expect(seenBy(requests).at(-1)).toBe(text());
  });

  it('stores nothing twice when a restored page sends its edits again', async () => {
    const { requests, text, type, moveLastWord, hidePage, seenBy } = setup();
    type('a ');
    await vi.advanceTimersByTimeAsync(0);
    moveLastWord();
    hidePage();
    hidePage();
    const batchIds = new Set(requests.map(({ batchId }) => batchId));
    expect(batchIds.size).toBe(2);

    for (let i = 0; i < requests.length; i++) {
      requests[i]!.answer('sent');
      await vi.advanceTimersByTimeAsync(0);
    }
    expect(new Set(requests.map(({ batchId }) => batchId))).toEqual(batchIds);

    type('later ');
    await vi.advanceTimersByTimeAsync(0);
    expect(seenBy(requests).at(-1)).toBe(text());
  });

  it('says when the server has the seed, and at once when there is none to send', async () => {
    const { outbox, requests, type } = setup();
    const onStored = vi.fn();
    outbox.seed(() => undefined, onStored);
    expect(onStored).toHaveBeenCalledTimes(1);

    outbox.seed(() => type('seed '), onStored);
    await vi.advanceTimersByTimeAsync(1000);
    expect(requests.map(({ seed }) => seed)).toEqual([true]);
    expect(onStored).toHaveBeenCalledTimes(1);
    requests[0]!.answer('sent');
    await vi.advanceTimersByTimeAsync(0);
    expect(onStored).toHaveBeenCalledTimes(2);
  });

  it('sends only the edits made before an unconfirmed seed', async () => {
    const { outbox, requests, text, type, hidePage, seenBy } = setup();
    type('a ');
    await vi.advanceTimersByTimeAsync(0);
    type('b ');
    const beforeSeed = text();
    outbox.seed(() => type('seed '));
    type('c ');
    hidePage();

    expect(requests.some(({ seed }) => seed)).toBe(false);
    expect(seenBy(requests).at(-1)).toBe(beforeSeed);
  });
});
