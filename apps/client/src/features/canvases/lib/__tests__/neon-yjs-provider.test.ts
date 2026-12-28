import {
  type AppendCanvasYjsInput,
  CANVAS_YJS_SEED_MAX_BYTES,
  CANVAS_YJS_UPDATE_MAX_BYTES,
  type LiveStream,
} from '@conduit/contract';
import { ORPCError } from '@orpc/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Awareness, encodeAwarenessUpdate } from 'y-protocols/awareness';
import { applyUpdate, Doc, encodeStateAsUpdate, encodeStateVector } from 'yjs';

import type {
  LiveStatus,
  LiveStreamRefusal,
  RawLiveUpdate,
} from '@/services/messages/live';

import {
  type CanvasYjsCheckpoint,
  createNeonYjsProvider,
  type NeonYjsApi,
} from '../neon-yjs-provider';

type Stream = {
  stream: LiveStream;
  onStatus: (status: LiveStatus) => void;
  onUpdate: (update: RawLiveUpdate) => void;
  onRefused: (refusal: LiveStreamRefusal) => void;
};

const RETENTION_MS = 5 * 60_000;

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

const stateOf = (...updates: Uint8Array[]) => {
  const merged = new Doc();
  for (const update of updates) applyUpdate(merged, update);
  return toBase64(encodeStateAsUpdate(merged));
};

const row = (rowId: string, update: Uint8Array) => ({
  rowId,
  row: { id: rowId, clientId: '1', update } as Record<string, unknown>,
});

const upsert = (rowId: string, update: Uint8Array): RawLiveUpdate => ({
  type: 'changes',
  changes: [{ type: 'upsert', rowId, row: row(rowId, update).row }],
  batch: { txids: ['1'] },
});

const never = () => new Promise<never>(() => undefined);

function setup({
  canWrite = true,
  checkpoint = { yjsState: null, yjsWatermark: '0' },
  checkpointAge = 0,
  doc = new Doc(),
}: {
  canWrite?: boolean;
  checkpoint?: CanvasYjsCheckpoint;
  checkpointAge?: number;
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
  const onDenied = vi.fn();
  const onEditorError = vi.fn();
  const provider = createNeonYjsProvider({
    canvasId: 'c1',
    doc,
    canWrite,
    checkpoint: { state: checkpoint, readAt: Date.now() - checkpointAge },
    api,
    openStream: (options) => {
      streams.push(options);
      return () => undefined;
    },
    onSeedRejected,
    onDenied,
    onEditorError,
  });
  const onSync = vi.fn();
  provider.on('sync', onSync);
  const statuses: string[] = [];
  provider.on('status', (event: { status: string }) => {
    statuses.push(event.status);
  });
  const stream = (kind: LiveStream['kind']) => {
    const found = streams.find((entry) => entry.stream.kind === kind);
    if (!found) throw new Error(`${kind} stream not open`);
    return found;
  };
  const yjsStream = () => stream('canvasYjs');
  const appended = () =>
    api.appendYjs.mock.calls.map(([input]) => input as AppendCanvasYjsInput);
  const open = async () => {
    provider.connect();
    await vi.advanceTimersByTimeAsync(0);
    yjsStream().onStatus('live');
    yjsStream().onUpdate({ type: 'rows', rows: [] });
    await vi.advanceTimersByTimeAsync(0);
  };
  return {
    doc,
    provider,
    api,
    streams,
    stream,
    yjsStream,
    open,
    onSync,
    onSeedRejected,
    onDenied,
    onEditorError,
    statuses,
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
  it('applies the compacted state together with the rows of the first result, then announces sync', async () => {
    const first = edit([], 'hello');
    const second = edit([first], ' world');
    const { doc, provider, yjsStream, onSync } = setup({
      checkpoint: { yjsState: toBase64(first), yjsWatermark: '7' },
    });

    provider.connect();
    await vi.advanceTimersByTimeAsync(0);

    expect(text(doc)).toBe('');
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

  it('shows the whole canvas when its rows arrive out of order', async () => {
    const updates: Uint8Array[] = [];
    for (const [letter, writer] of Object.entries({
      a: 2,
      b: 1,
      c: 2,
      d: 2,
      e: 1,
      f: 1,
    })) {
      const other = new Doc();
      for (const update of updates) applyUpdate(other, update);
      other.clientID = writer;
      other.once('update', (update: Uint8Array) => updates.push(update));
      other.getText('t').insert(other.getText('t').length, letter);
    }
    const { doc, provider, yjsStream } = setup();
    provider.connect();
    await vi.advanceTimersByTimeAsync(0);

    // Yjs alone stops after "ab" in this order, although it has every update.
    const rows = [2, 5, 3, 0, 1, 4].map((i) => row(String(i + 8), updates[i]!));
    yjsStream().onUpdate({ type: 'rows', rows });
    expect(text(doc)).toBe('abcdef');
  });

  it('skips a row it cannot decode and applies the ones after it', async () => {
    const { doc, provider, yjsStream, onEditorError } = setup();
    provider.connect();
    await vi.advanceTimersByTimeAsync(0);

    yjsStream().onUpdate({
      type: 'rows',
      rows: [
        row('r1', Uint8Array.from([255, 255, 255])),
        row('r2', edit([], 'a')),
      ],
    });
    expect(text(doc)).toBe('a');
    expect(onEditorError).not.toHaveBeenCalled();
  });

  it('reports an editor that fails on a remote edit and gives it no later one', async () => {
    const first = edit([], 'a');
    const { doc, provider, yjsStream, onEditorError } = setup();
    const failure = new Error('editor failed');
    doc.getText('t').observe(() => {
      throw failure;
    });
    provider.connect();
    await vi.advanceTimersByTimeAsync(0);

    yjsStream().onUpdate({ type: 'rows', rows: [row('r1', first)] });
    expect(onEditorError).toHaveBeenCalledExactlyOnceWith(failure);

    yjsStream().onUpdate({
      type: 'changes',
      changes: [
        { type: 'upsert', rowId: 'r2', row: row('r2', edit([first], 'b')).row },
      ],
      batch: { txids: ['1'] },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(text(doc)).toBe('a');
    expect(onEditorError).toHaveBeenCalledOnce();
  });

  it('reports an editor whose repairs never settle and gives it no later edit', async () => {
    const peer = new Doc();
    const letters = 'abcdefghijklmnopqrst';
    peer.getText('t').insert(0, letters);
    const opened = encodeStateAsUpdate(peer);
    // Each move takes the first letter to another place, so each one crosses the moves before it.
    const crossings = Array.from(letters.slice(1), (_, i) => {
      const before = encodeStateVector(peer);
      const move = ['move', peer.clientID, 0, peer.clientID, i + 1, 1];
      peer.getArray('moves').push([move]);
      return encodeStateAsUpdate(peer, before);
    });
    const later = edit([opened, ...crossings], '!');

    const { doc, provider, yjsStream, onEditorError } = setup();
    provider.connect();
    await vi.advanceTimersByTimeAsync(0);
    yjsStream().onUpdate({ type: 'rows', rows: [row('r1', opened)] });
    await vi.advanceTimersByTimeAsync(0);

    const push = async (rowId: string, updates: Uint8Array[]) => {
      yjsStream().onUpdate({
        type: 'changes',
        changes: updates.map((update, i) => ({
          type: 'upsert' as const,
          rowId: `${rowId}-${i}`,
          row: row(`${rowId}-${i}`, update).row,
        })),
        batch: { txids: ['1'] },
      });
      await vi.advanceTimersByTimeAsync(0);
    };
    const started = crossings.splice(0, 2);
    // The provider applies edits with itself as the origin, so any other origin is a repair.
    doc.on('update', (_update, origin) => {
      if (origin === provider || origin === 'crossing') return;
      const next = crossings.shift();
      if (next) applyUpdate(doc, next, 'crossing');
    });
    await push('r2', started);
    expect(onEditorError).toHaveBeenCalledExactlyOnceWith(expect.any(Error));

    await push('r3', [later]);
    expect(text(doc)).not.toContain('!');
    expect(onEditorError).toHaveBeenCalledOnce();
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
    await vi.advanceTimersByTimeAsync(0);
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

    api.openYjs.mockResolvedValueOnce({
      yjsState: stateOf(first, folded),
      yjsWatermark: '9',
    });
    yjsStream().onUpdate({ type: 'rows', rows: [] });
    await vi.advanceTimersByTimeAsync(0);

    expect(api.openYjs).toHaveBeenCalledTimes(1);
    expect(text(doc)).toBe('ab');
    expect(onSync).toHaveBeenCalledTimes(1);
  });

  it('retries a failed state refetch and reports connected only once it applies', async () => {
    const first = edit([], 'a');
    const folded = edit([first], 'b');
    const later = edit([first, folded], 'c');
    const { doc, provider, api, yjsStream, open } = setup();
    await open();
    expect(provider.getStatus()).toBe('connected');

    api.openYjs
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({
        yjsState: stateOf(first, folded),
        yjsWatermark: '9',
      });
    yjsStream().onUpdate({ type: 'rows', rows: [row('r1', first)] });
    await vi.advanceTimersByTimeAsync(0);
    yjsStream().onUpdate(upsert('r3', later));
    await vi.advanceTimersByTimeAsync(0);
    expect(text(doc)).toBe('');
    expect(provider.getStatus()).toBe('disconnected');

    await vi.advanceTimersByTimeAsync(1000);
    expect(api.openYjs).toHaveBeenCalledTimes(2);
    expect(text(doc)).toBe('abc');
    expect(provider.getStatus()).toBe('connected');
  });

  it('announces sync only once a stale opening shows the state and the rows that waited for it', async () => {
    const first = edit([], 'a');
    const pruned = edit([first], 'b');
    const kept = edit([first, pruned], 'c');
    const live = edit([first, pruned, kept], 'd');
    const { doc, provider, api, yjsStream } = setup({
      checkpoint: { yjsState: toBase64(first), yjsWatermark: '1' },
      checkpointAge: RETENTION_MS,
    });
    api.openYjs.mockResolvedValueOnce({
      yjsState: stateOf(first, pruned),
      yjsWatermark: '2',
    });
    const seenAtSync: string[] = [];
    provider.on('sync', () => seenAtSync.push(text(doc)));
    provider.connect();
    await vi.advanceTimersByTimeAsync(0);

    yjsStream().onUpdate({ type: 'rows', rows: [row('r3', kept)] });
    yjsStream().onUpdate(upsert('r4', live));
    expect(text(doc)).toBe('');
    await vi.advanceTimersByTimeAsync(0);
    expect(seenAtSync).toEqual(['abcd']);
  });

  it('waits for the last state when another full result arrives during a refetch', async () => {
    const first = edit([], 'a');
    const pruned = edit([first], 'b');
    const kept = edit([first, pruned], 'c');
    const { doc, api, yjsStream, open } = setup();
    await open();

    const answers: ((state: CanvasYjsCheckpoint) => void)[] = [];
    api.openYjs.mockImplementation(
      () => new Promise((resolve) => answers.push(resolve))
    );
    yjsStream().onUpdate({ type: 'rows', rows: [row('r1', first)] });
    yjsStream().onUpdate({ type: 'rows', rows: [row('r3', kept)] });
    answers[0]!({ yjsState: stateOf(first), yjsWatermark: '1' });
    await vi.advanceTimersByTimeAsync(0);
    expect(text(doc)).toBe('');

    answers[1]!({ yjsState: stateOf(first, pruned), yjsWatermark: '2' });
    await vi.advanceTimersByTimeAsync(0);
    expect(text(doc)).toBe('abc');
  });

  it('sends local edits while other people’s wait for the state', async () => {
    const { doc, api, yjsStream, open, appended } = setup();
    await open();
    api.openYjs.mockImplementation(never);
    yjsStream().onUpdate({ type: 'rows', rows: [row('r1', edit([], 'a'))] });

    doc.getText('t').insert(0, 'typed');
    await vi.advanceTimersByTimeAsync(50);
    expect(text(doc)).toBe('typed');
    expect(appended()).toHaveLength(1);
  });

  it('applies nothing that waited for the state after it disconnects', async () => {
    const first = edit([], 'a');
    const { doc, provider, api, yjsStream, open } = setup();
    await open();
    let answer!: (state: CanvasYjsCheckpoint) => void;
    api.openYjs.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        })
    );
    yjsStream().onUpdate({ type: 'rows', rows: [row('r1', first)] });
    provider.disconnect();
    answer({ yjsState: stateOf(first), yjsWatermark: '1' });
    await vi.advanceTimersByTimeAsync(0);
    expect(text(doc)).toBe('');
  });

  it('stops refetching and reports why when the server refuses the state', async () => {
    const { doc, provider, api, yjsStream, open, onDenied } = setup();
    await open();

    api.openYjs.mockRejectedValue(new ORPCError('NOT_FOUND'));
    yjsStream().onUpdate({ type: 'rows', rows: [row('r1', edit([], 'a'))] });
    await vi.advanceTimersByTimeAsync(30_000);
    yjsStream().onUpdate(upsert('r2', edit([], 'b')));
    await vi.advanceTimersByTimeAsync(0);
    expect(text(doc)).toBe('');

    expect(api.openYjs).toHaveBeenCalledTimes(1);
    expect(onDenied).toHaveBeenCalledWith(
      'You can no longer open this canvas.'
    );
    expect(provider.getStatus()).not.toBe('connected');
  });

  it.each([
    ['older than the retention window', RETENTION_MS + 1],
    ['read within 30 seconds of the retention window', RETENTION_MS - 29_000],
  ])(
    'refetches a checkpoint %s before announcing sync',
    async (_label, checkpointAge) => {
      const first = edit([], 'a');
      const pruned = edit([first], 'b');
      const { doc, provider, api, yjsStream, onSync } = setup({
        checkpoint: { yjsState: toBase64(first), yjsWatermark: '1' },
        checkpointAge,
      });
      api.openYjs.mockResolvedValueOnce({
        yjsState: stateOf(first, pruned),
        yjsWatermark: '5',
      });
      provider.connect();
      await vi.advanceTimersByTimeAsync(0);

      yjsStream().onUpdate({ type: 'rows', rows: [] });
      expect(onSync).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(0);

      expect(api.openYjs).toHaveBeenCalledTimes(1);
      expect(text(doc)).toBe('ab');
      expect(onSync).toHaveBeenCalledTimes(1);
    }
  );

  it('reports why when the stream is refused', async () => {
    const { provider, stream, onDenied } = setup();
    provider.connect();
    await vi.advanceTimersByTimeAsync(0);

    stream('canvasYjs').onRefused('REALTIME_UNAVAILABLE');
    expect(onDenied).toHaveBeenCalledWith(
      'Live updates are not available right now.'
    );
  });

  it('retries a failed batch with the same batchId', async () => {
    const { doc, api, appended, open } = setup();
    await open();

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

  it.each([
    ['FORBIDDEN', 'You can no longer edit this canvas.'],
    ['NOT_FOUND', 'You can no longer open this canvas.'],
    [
      'CHANNEL_ARCHIVED',
      'This channel is archived, so its canvas is read-only.',
    ],
    ['CANVAS_YJS_SIZE_LIMIT', 'This canvas is too large to edit.'],
    [
      'INVALID_YJS_UPDATE',
      'An edit couldn’t be saved. Reload to keep editing.',
    ],
  ])('stops sending once an append fails with %s', async (code, reason) => {
    const { doc, api, appended, open, onDenied } = setup();
    await open();

    api.appendYjs.mockRejectedValue(new ORPCError(code));
    doc.getText('t').insert(0, 'typed');
    await vi.advanceTimersByTimeAsync(50);
    doc.getText('t').insert(0, 'more');
    await vi.advanceTimersByTimeAsync(30_000);

    expect(appended()).toHaveLength(1);
    expect(onDenied).toHaveBeenCalledWith(reason);
  });

  it('refuses a value that is too large and has no place to cut, instead of sending it', async () => {
    const { doc, appended, open, onDenied } = setup();
    await open();

    doc.getMap('m').set('k', 'x'.repeat(CANVAS_YJS_UPDATE_MAX_BYTES + 1));
    await vi.advanceTimersByTimeAsync(30_000);

    expect(appended()).toHaveLength(0);
    expect(onDenied).toHaveBeenCalledWith(
      'An edit is too large to save. Reload to keep editing.'
    );
  });

  it('sends a seed larger than an edit can be in one piece, and the edits after it', async () => {
    const { doc, provider, appended, open, onDenied } = setup();
    await open();

    const text = 'x'.repeat(CANVAS_YJS_UPDATE_MAX_BYTES + 1);
    provider.seed(() => doc.getText('t').insert(0, text));
    await vi.advanceTimersByTimeAsync(50);
    doc.getText('t').insert(0, 'typed');
    await vi.advanceTimersByTimeAsync(50);

    expect(appended().map(({ seed }) => seed)).toEqual([true, undefined]);
    const seeded = new Doc();
    applyUpdate(seeded, Buffer.from(appended()[0]!.update, 'base64'));
    expect(seeded.getText('t').length).toBe(text.length);
    expect(onDenied).not.toHaveBeenCalled();
  });

  it('refuses a seed too large for one request instead of sending a part of it', async () => {
    const { doc, provider, appended, open, onDenied } = setup();
    await open();

    const text = 'x'.repeat(CANVAS_YJS_SEED_MAX_BYTES + 1);
    provider.seed(() => doc.getText('t').insert(0, text));
    await vi.advanceTimersByTimeAsync(30_000);

    expect(appended()).toHaveLength(0);
    expect(onDenied.mock.calls).toEqual([
      ['This canvas is too large to edit.'],
    ]);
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
    const { doc, provider, api, appended, open, onSeedRejected } = setup();
    await open();

    api.appendYjs.mockRejectedValueOnce(new ORPCError('already_seeded'));
    provider.seed(() => doc.getText('t').insert(0, 'seed'));
    await vi.advanceTimersByTimeAsync(50);

    expect(appended()[0]!.seed).toBe(true);
    expect(onSeedRejected).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(appended()).toHaveLength(1);
  });

  it('marks only the seed’s own edit, so a seed that writes nothing leaves the next edit unmarked', async () => {
    const { doc, provider, appended, open } = setup();
    await open();

    provider.seed(() => undefined);
    doc.getText('t').insert(0, 'typed');
    await vi.advanceTimersByTimeAsync(50);

    provider.seed(() => doc.getText('t').insert(0, 'seed'));
    doc.getText('t').insert(0, 'after');
    await vi.advanceTimersByTimeAsync(50);

    expect(appended().map((input) => input.seed)).toEqual([
      undefined,
      true,
      undefined,
    ]);
  });

  it('sends nothing past an unconfirmed seed when the page hides', async () => {
    const { doc, provider, api, appended, open } = setup();
    await open();

    api.appendYjs.mockImplementation(never);
    provider.seed(() => doc.getText('t').insert(0, 'seed'));
    await vi.advanceTimersByTimeAsync(50);
    doc.getText('t').insert(4, ' typed');
    window.dispatchEvent(new Event('pagehide'));

    expect(appended().length).toBeGreaterThan(0);
    expect(appended().every((input) => input.seed)).toBe(true);
  });

  it('keeps the cursor and the checkpoint across a Strict Mode remount, and clears the cursor once gone', async () => {
    const { provider, api } = setup();
    provider.connect();
    provider.disconnect();
    provider.connect();
    await vi.advanceTimersByTimeAsync(0);

    expect(api.clearAwareness).not.toHaveBeenCalled();
    expect(api.openYjs).not.toHaveBeenCalled();

    provider.disconnect();
    await vi.advanceTimersByTimeAsync(0);
    expect(api.clearAwareness).toHaveBeenCalledTimes(1);
  });

  it('lists peers by the server-set user on their awareness row, and drops a removed row', async () => {
    const { provider, stream } = setup();
    provider.connect();
    await vi.advanceTimersByTimeAsync(0);

    const peerDoc = new Doc();
    const peerAwareness = new Awareness(peerDoc);
    peerAwareness.setLocalState({
      name: 'Forged name',
      color: '#123456',
      focusing: false,
      anchorPos: null,
      focusPos: null,
      awarenessData: {},
    });
    stream('canvasAwareness').onUpdate({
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

    stream('canvasAwareness').onUpdate({
      type: 'changes',
      changes: [{ type: 'remove', rowId: 'a1' }],
      batch: { txids: ['1'] },
    });
    expect(provider.getPeers()).toEqual([]);
    peerAwareness.destroy();
  });

  it('asks only for people seen in the last 30 seconds', async () => {
    const { provider, stream } = setup();
    provider.connect();
    await vi.advanceTimersByTimeAsync(0);

    expect(stream('canvasAwareness').stream).toEqual({
      kind: 'canvasAwareness',
      canvasId: 'c1',
      since: new Date(Date.now() - 30_000),
    });
  });

  it('drops a peer that goes quiet, even when it connects after a release', async () => {
    const { provider, stream } = setup();
    provider.disconnect();
    await vi.advanceTimersByTimeAsync(0);
    provider.connect();
    await vi.advanceTimersByTimeAsync(0);

    const peerDoc = new Doc();
    const peerAwareness = new Awareness(peerDoc);
    peerAwareness.setLocalState({
      name: 'Peer',
      color: '#123456',
      focusing: false,
      anchorPos: null,
      focusPos: null,
      awarenessData: {},
    });
    stream('canvasAwareness').onUpdate({
      type: 'rows',
      rows: [
        {
          rowId: 'a1',
          row: {
            clientId: String(peerDoc.clientID),
            userId: 'user-b',
            canWrite: true,
            update: encodeAwarenessUpdate(peerAwareness, [peerDoc.clientID]),
          },
        },
      ],
    });

    await vi.advanceTimersByTimeAsync(20_000);
    expect(provider.getPeers()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(provider.getPeers()).toEqual([]);
    peerAwareness.destroy();
  });

  it.each([
    ['a state missing its cursor fields', { name: 'Peer' }],
    [
      'a position Yjs cannot resolve',
      {
        name: 'Peer',
        color: '#123456',
        focusing: true,
        anchorPos: { item: { client: 'x' }, type: null, tname: null, assoc: 0 },
        focusPos: null,
      },
    ],
    [
      'a position with a negative clock',
      {
        name: 'Peer',
        color: '#123456',
        focusing: true,
        anchorPos: {
          item: { client: 1, clock: -1 },
          type: null,
          tname: null,
          assoc: 0,
        },
        focusPos: null,
      },
    ],
  ])('drops %s', async (_label, state) => {
    const { provider, stream } = setup();
    provider.connect();
    await vi.advanceTimersByTimeAsync(0);

    const peerDoc = new Doc();
    const peerAwareness = new Awareness(peerDoc);
    peerAwareness.setLocalState(state);
    stream('canvasAwareness').onUpdate({
      type: 'rows',
      rows: [
        {
          rowId: 'a1',
          row: {
            clientId: String(peerDoc.clientID),
            userId: 'user-b',
            canWrite: true,
            update: encodeAwarenessUpdate(peerAwareness, [peerDoc.clientID]),
          },
        },
      ],
    });

    expect(provider.getPeers()).toEqual([]);
    expect(provider.awareness.getStates().has(peerDoc.clientID)).toBe(false);
    peerAwareness.destroy();
  });

  it('converges two docs after out-of-order and duplicated delivery', async () => {
    const a = setup();
    const b = setup();
    for (const side of [a, b]) await side.open();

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

  it('keeps at most one awareness request in flight and coalesces intermediate updates', async () => {
    const { provider, api, open } = setup();
    let resolveInFlight!: () => void;
    api.setAwareness.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveInFlight = resolve;
        })
    );
    await open();

    const cursor = (offset: number) => ({
      name: 'User A',
      color: '#2563eb',
      focusing: true,
      anchorPos: {
        item: { client: 1, clock: offset },
        type: null,
        tname: null,
        assoc: 0,
      },
      focusPos: null,
      awarenessData: {},
    });

    provider.awareness.setLocalState(cursor(1));
    expect(api.setAwareness).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(150);
    provider.awareness.setLocalState(cursor(2));
    await vi.advanceTimersByTimeAsync(150);
    provider.awareness.setLocalState(cursor(3));
    expect(api.setAwareness).toHaveBeenCalledTimes(1);

    resolveInFlight();
    await vi.advanceTimersByTimeAsync(0);
    expect(api.setAwareness).toHaveBeenCalledTimes(2);
  });
});
