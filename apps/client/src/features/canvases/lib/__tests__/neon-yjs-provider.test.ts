import type { AppendCanvasYjsInput, LiveStream } from '@conduit/contract';
import { ORPCError } from '@orpc/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Awareness, encodeAwarenessUpdate } from 'y-protocols/awareness';
import { applyUpdate, Doc, encodeStateAsUpdate } from 'yjs';

import type { LiveStatus, RawLiveUpdate } from '@/services/messages/live';

import {
  type CanvasYjsCheckpoint,
  createNeonYjsProvider,
  type NeonYjsApi,
} from '../neon-yjs-provider';

type Stream = {
  stream: LiveStream;
  onStatus: (status: LiveStatus) => void;
  onUpdate: (update: RawLiveUpdate) => void;
};

const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
const fromBase64 = (text: string) =>
  new Uint8Array(Buffer.from(text, 'base64'));

/** Another client's update that appends `text` to a doc holding `history`. */
function edit(history: Uint8Array[], text: string) {
  const writer = new Doc();
  for (const update of history) applyUpdate(writer, update);
  let captured: Uint8Array | null = null;
  writer.on('update', (update: Uint8Array) => {
    captured = update;
  });
  writer.getText('t').insert(writer.getText('t').length, text);
  return captured!;
}

const row = (rowId: string, update: Uint8Array) => ({
  rowId,
  row: { id: rowId, clientId: '1', update } as Record<string, unknown>,
});

function setup({
  canWrite = true,
  checkpoint = { yjsState: null, yjsWatermark: '0' },
  doc = new Doc(),
}: {
  canWrite?: boolean;
  checkpoint?: CanvasYjsCheckpoint;
  doc?: Doc;
} = {}) {
  const streams: Stream[] = [];
  const api = {
    openYjs: vi.fn<NeonYjsApi['openYjs']>(async () => checkpoint),
    appendYjs: vi.fn<NeonYjsApi['appendYjs']>(async () => undefined),
    setAwareness: vi.fn<NeonYjsApi['setAwareness']>(async () => undefined),
    clearAwareness: vi.fn<NeonYjsApi['clearAwareness']>(async () => undefined),
  };
  const onSeedRejected = vi.fn();
  const provider = createNeonYjsProvider({
    canvasId: 'c1',
    doc,
    canWrite,
    checkpoint,
    api,
    openStream: (options) => {
      streams.push(options);
      return () => undefined;
    },
    onSeedRejected,
    onDenied: vi.fn(),
  });
  const onSync = vi.fn();
  provider.on('sync', onSync);
  const yjsStream = () => {
    const found = streams.find((entry) => entry.stream.kind === 'canvasYjs');
    if (!found) throw new Error('canvasYjs stream not open');
    return found;
  };
  const appended = () =>
    api.appendYjs.mock.calls.map(([input]) => input as AppendCanvasYjsInput);
  return {
    doc,
    provider,
    api,
    streams,
    yjsStream,
    onSync,
    onSeedRejected,
    appended,
  };
}

const text = (doc: Doc) => doc.getText('t').toString();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', new EventTarget());
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('createNeonYjsProvider', () => {
  it('applies the compacted state, then every row of the first result, then announces sync', async () => {
    const first = edit([], 'hello');
    const second = edit([first], ' world');
    const { doc, provider, yjsStream, onSync } = setup({
      checkpoint: { yjsState: toBase64(first), yjsWatermark: '7' },
    });

    provider.connect();
    await vi.advanceTimersByTimeAsync(0);

    expect(text(doc)).toBe('hello');
    expect(yjsStream().stream).toEqual({
      kind: 'canvasYjs',
      canvasId: 'c1',
      after: '7',
    });
    expect(onSync).not.toHaveBeenCalled();

    yjsStream().onUpdate({ type: 'rows', rows: [row('r1', second)] });
    expect(text(doc)).toBe('hello world');
    expect(onSync).toHaveBeenCalledWith(true);
  });

  it('applies an upserted row and ignores a removed one', async () => {
    const first = edit([], 'a');
    const second = edit([first], 'b');
    const { doc, provider, yjsStream } = setup();
    provider.connect();
    await vi.advanceTimersByTimeAsync(0);
    yjsStream().onUpdate({ type: 'rows', rows: [row('r1', first)] });

    yjsStream().onUpdate({
      type: 'changes',
      changes: [{ type: 'upsert', rowId: 'r2', row: row('r2', second).row }],
      batch: { txids: ['1'] },
    });
    expect(text(doc)).toBe('ab');

    yjsStream().onUpdate({
      type: 'changes',
      changes: [{ type: 'remove', rowId: 'r1' }],
      batch: { txids: ['2'] },
    });
    expect(text(doc)).toBe('ab');
  });

  it('reads the state again on a later full result, so rows compacted while away still arrive', async () => {
    const first = edit([], 'a');
    const folded = edit([first], 'b');
    const { doc, provider, api, yjsStream, onSync } = setup();
    provider.connect();
    await vi.advanceTimersByTimeAsync(0);
    yjsStream().onUpdate({ type: 'rows', rows: [row('r1', first)] });
    expect(api.openYjs).not.toHaveBeenCalled();

    const merged = new Doc();
    applyUpdate(merged, first);
    applyUpdate(merged, folded);
    api.openYjs.mockResolvedValueOnce({
      yjsState: toBase64(encodeStateAsUpdate(merged)),
      yjsWatermark: '9',
    });
    yjsStream().onUpdate({ type: 'rows', rows: [] });
    await vi.advanceTimersByTimeAsync(0);

    expect(api.openYjs).toHaveBeenCalledTimes(1);
    expect(text(doc)).toBe('ab');
    expect(onSync).toHaveBeenCalledTimes(1);
  });

  it('retries a failed batch with the same batchId', async () => {
    const { doc, provider, api, yjsStream, appended } = setup();
    provider.connect();
    await vi.advanceTimersByTimeAsync(0);
    yjsStream().onUpdate({ type: 'rows', rows: [] });

    api.appendYjs.mockRejectedValueOnce(new Error('offline'));
    doc.getText('t').insert(0, 'typed');
    await vi.advanceTimersByTimeAsync(50);
    expect(appended()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1000);
    const [failed, retried] = appended();
    expect(retried).toBeDefined();
    expect(retried!.batchId).toBe(failed!.batchId);
    expect(retried!.update).toBe(failed!.update);

    const replay = new Doc();
    applyUpdate(replay, fromBase64(retried!.update));
    expect(text(replay)).toBe('typed');
  });

  it('sends nothing for a viewer', async () => {
    const { doc, provider, appended } = setup({ canWrite: false });
    provider.connect();
    await vi.advanceTimersByTimeAsync(0);
    doc.getText('t').insert(0, 'local only');
    await vi.advanceTimersByTimeAsync(100);
    expect(appended()).toHaveLength(0);
  });

  it('marks the seed batch, and hands control back when another seed landed first', async () => {
    const { doc, provider, api, yjsStream, appended, onSeedRejected } = setup();
    provider.connect();
    await vi.advanceTimersByTimeAsync(0);
    yjsStream().onUpdate({ type: 'rows', rows: [] });

    api.appendYjs.mockRejectedValueOnce(new ORPCError('already_seeded'));
    provider.markSeed();
    doc.getText('t').insert(0, 'seed');
    await vi.advanceTimersByTimeAsync(50);

    expect(appended()[0]!.seed).toBe(true);
    expect(onSeedRejected).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(appended()).toHaveLength(1);
  });

  it('lists peers by the server-set user on their awareness row, and drops a removed row', async () => {
    const { provider, streams } = setup();
    provider.connect();
    await vi.advanceTimersByTimeAsync(0);
    const awarenessStream = streams.find(
      (entry) => entry.stream.kind === 'canvasAwareness'
    )!;

    const peerDoc = new Doc();
    const peerAwareness = new Awareness(peerDoc);
    peerAwareness.setLocalState({ name: 'Forged name' });
    awarenessStream.onUpdate({
      type: 'rows',
      rows: [
        {
          rowId: 'a1',
          row: {
            clientId: String(peerDoc.clientID),
            userId: 'user-b',
            canWrite: false,
            update: encodeAwarenessUpdate(peerAwareness, [peerDoc.clientID]),
          },
        },
      ],
    });
    expect(provider.getPeers()).toEqual([
      { clientId: peerDoc.clientID, userId: 'user-b', canWrite: false },
    ]);

    awarenessStream.onUpdate({
      type: 'changes',
      changes: [{ type: 'remove', rowId: 'a1' }],
      batch: { txids: ['1'] },
    });
    expect(provider.getPeers()).toEqual([]);
    peerAwareness.destroy();
  });

  it('converges two docs after out-of-order and duplicated delivery', async () => {
    const a = setup();
    const b = setup();
    for (const side of [a, b]) {
      side.provider.connect();
      await vi.advanceTimersByTimeAsync(0);
      side.yjsStream().onUpdate({ type: 'rows', rows: [] });
    }

    a.doc.getText('t').insert(0, 'AAA');
    b.doc.getText('t').insert(0, 'BBB');
    await vi.advanceTimersByTimeAsync(50);
    a.doc.getText('t').insert(1, 'x');
    b.doc.getText('t').insert(2, 'y');
    await vi.advanceTimersByTimeAsync(50);

    const log = [...a.appended(), ...b.appended()].map((input, index) => ({
      rowId: `r${index}`,
      update: fromBase64(input.update),
    }));
    expect(log).toHaveLength(4);

    const deliver = (side: typeof a, order: typeof log) =>
      side.yjsStream().onUpdate({
        type: 'changes',
        changes: order.map(({ rowId, update }) => ({
          type: 'upsert' as const,
          rowId,
          row: row(rowId, update).row,
        })),
        batch: { txids: ['1'] },
      });
    deliver(a, [...log].reverse());
    deliver(a, log);
    deliver(b, [log[3]!, log[1]!, log[1]!, log[2]!, log[0]!]);

    expect(text(a.doc)).toBe(text(b.doc));
    expect(text(a.doc)).toHaveLength(8);
  });
});
