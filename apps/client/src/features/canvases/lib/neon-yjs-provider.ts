import {
  type AppendCanvasYjsInput,
  canvasErrors,
  type ClearCanvasAwarenessInput,
  type LiveStream,
  type OpenCanvasYjsResult,
  realtimeErrors,
  type SetCanvasAwarenessInput,
} from '@conduit/contract';
import type { Provider } from '@lexical/yjs';
import { ORPCError } from '@orpc/client';
import {
  applyAwarenessUpdate,
  Awareness,
  encodeAwarenessUpdate,
  outdatedTimeout,
  removeAwarenessStates,
} from 'y-protocols/awareness';
import type { Doc } from 'yjs';

import type {
  LiveStatus,
  LiveStreamRefusal,
  RawLiveUpdate,
} from '@/services/messages/live';

import { createCursorSync } from './canvas-cursor-sync';
import { createRemoteEdits } from './canvas-remote-edits';
import { createYjsOutbox, type YjsOutbox } from './yjs-outbox';

export type CanvasYjsCheckpoint = OpenCanvasYjsResult;

/** A checkpoint and the `Date.now()` time it was read, no earlier than its request started. */
export type ReadCanvasYjsCheckpoint = {
  state: CanvasYjsCheckpoint;
  readAt: number;
};

export type NeonYjsApi = {
  openYjs: (canvasId: string) => Promise<OpenCanvasYjsResult>;
  appendYjs: (
    input: AppendCanvasYjsInput,
    options: { keepalive: boolean }
  ) => Promise<unknown>;
  setAwareness: (input: SetCanvasAwarenessInput) => Promise<unknown>;
  clearAwareness: (
    input: ClearCanvasAwarenessInput,
    options: { keepalive: boolean }
  ) => Promise<unknown>;
};

export type OpenRawStream = (options: {
  stream: LiveStream;
  onStatus: (status: LiveStatus) => void;
  onUpdate: (update: RawLiveUpdate) => void;
  onRefused: (refusal: LiveStreamRefusal) => void;
}) => () => void;

/** Someone else on the canvas. `userId` and `canWrite` are set by the server, never by the peer. */
export type CanvasPeer = {
  clientId: number;
  userId: string;
  canWrite: boolean;
};

export type NeonYjsStatus = 'connecting' | 'connected' | 'disconnected';

type ProviderEvent = 'sync' | 'status' | 'update' | 'reload';

const AWARENESS_THROTTLE_MS = 100;
const AWARENESS_HEARTBEAT_MS = 10_000;
/**
 * The server prunes folded rows five minutes after they land, so an older checkpoint may lack them. The
 * 30 seconds to spare cover the stream's own delay.
 */
const CHECKPOINT_STALE_MS = 5 * 60_000 - 30_000;

/** Why a canvas call failed in a way no retry can fix. Every other failure is retried. */
const REFUSALS = {
  NOT_FOUND: 'You can no longer open this canvas.',
  FORBIDDEN: 'You can no longer edit this canvas.',
  CHANNEL_ARCHIVED: canvasErrors.CHANNEL_ARCHIVED.message,
  CANVAS_YJS_SIZE_LIMIT: canvasErrors.CANVAS_YJS_SIZE_LIMIT.message,
  INVALID_YJS_UPDATE: 'An edit couldn’t be saved. Reload to keep editing.',
} satisfies Partial<Record<keyof typeof canvasErrors, string>>;

const STREAM_REFUSALS = {
  NOT_FOUND: REFUSALS.NOT_FOUND,
  REALTIME_UNAVAILABLE: realtimeErrors.REALTIME_UNAVAILABLE.message,
} satisfies Record<LiveStreamRefusal, string>;

export const refusalOf = (error: unknown) =>
  error instanceof ORPCError && Object.hasOwn(REFUSALS, error.code)
    ? REFUSALS[error.code as keyof typeof REFUSALS]
    : null;

const openRetryDelay = (attempt: number) =>
  Math.min(10_000, 1000 * 2 ** attempt);

const toBase64 = (bytes: Uint8Array) => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
};

const fromBase64 = (text: string) =>
  Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

const bytesOf = (row: Record<string, unknown>) =>
  row.update instanceof Uint8Array ? row.update : null;

/**
 * The stream sends rows in any order. Yjs can then stop part of the way for good, although it has every update, and the
 * canvas opens blank. An update only builds on rows with a lower id.
 */
const inOrder = <Entry extends { row: Record<string, unknown> }>(
  rows: readonly Entry[]
) => [...rows].sort((a, b) => Number(a.row.id) - Number(b.row.id));

function decodeAwarenessStates(update: Uint8Array) {
  let pos = 0;
  const readVarUint = () => {
    let value = 0;
    let scale = 1;
    let byte: number | undefined;
    do {
      byte = update[pos++];
      if (byte === undefined) throw new RangeError('Truncated update');
      value += (byte & 0x7f) * scale;
      scale *= 128;
    } while (byte & 0x80);
    return value;
  };
  try {
    const entries: [number, unknown][] = [];
    for (let count = readVarUint(); count > 0; count--) {
      const id = readVarUint();
      readVarUint();
      const length = readVarUint();
      if (pos + length > update.length) return null;
      const json = new TextDecoder().decode(update.subarray(pos, pos + length));
      pos += length;
      entries.push([id, JSON.parse(json)]);
    }
    return entries;
  } catch {
    return null;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isCount = (value: unknown, max = Number.MAX_SAFE_INTEGER) =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  value <= max;

const isYjsId = (value: unknown) =>
  value === null ||
  (isRecord(value) &&
    isCount(value.client, 0xffff_ffff) &&
    isCount(value.clock));

const isRelativePosition = (value: unknown) =>
  value === null ||
  (isRecord(value) &&
    isYjsId(value.item) &&
    isYjsId(value.type) &&
    (value.tname === null || typeof value.tname === 'string') &&
    (value.item !== null || value.type !== null || value.tname !== null) &&
    typeof value.assoc === 'number');

/** Whether `@lexical/yjs` can draw this cursor. It throws while syncing cursors on any other shape. */
const isCursorState = (state: unknown) =>
  state === null ||
  (isRecord(state) &&
    typeof state.name === 'string' &&
    typeof state.color === 'string' &&
    typeof state.focusing === 'boolean' &&
    isRelativePosition(state.anchorPos) &&
    isRelativePosition(state.focusPos));

/**
 * The `Provider` that `@lexical/yjs` takes, syncing one canvas through Postgres and Neon Realtime.
 * `connect` reads the compacted state, then streams every update row after its watermark. Local edits go
 * out through the outbox, and cursors through `y-protocols` awareness rows.
 *
 * `checkpoint` is the state the opening already read, so connecting skips one request.
 */
export function createNeonYjsProvider({
  canvasId,
  doc,
  canWrite,
  checkpoint,
  api,
  openStream,
  onSeedRejected,
  onDenied,
  onEditorError,
  onDiverged = () => {},
}: {
  canvasId: string;
  doc: Doc;
  canWrite: boolean;
  checkpoint?: ReadCanvasYjsCheckpoint;
  api: NeonYjsApi;
  openStream: OpenRawStream;
  onSeedRejected: () => void;
  onDenied: (reason: string) => void;
  /** The editor could not show a remote edit. It may show no later one until it opens a fresh doc. */
  onEditorError: (error: unknown) => void;
  /** A viewer shows something else than the writers do, and only a fresh doc can mend that. */
  onDiverged?: () => void;
}) {
  const listeners = new Map<ProviderEvent, Set<(arg: never) => void>>();
  const emit = (type: ProviderEvent, arg: unknown) => {
    for (const listener of listeners.get(type) ?? []) listener(arg as never);
  };
  const awareness = new Awareness(doc);
  const clientId = String(doc.clientID);
  const peerListeners = new Set<() => void>();
  const peerRows = new Map<number, Omit<CanvasPeer, 'clientId'>>();
  let awarenessRowIds = new Map<string, number>();
  let peers: CanvasPeer[] = [];

  let session: { stop: () => void } | null = null;
  let status: NeonYjsStatus = 'connecting';
  let streamStatus: LiveStatus = 'connecting';
  let streamWasLive = false;
  let openFailing = false;
  let catchingUp = false;
  let outbox: YjsOutbox | null = null;

  let releaseTimer: ReturnType<typeof setTimeout> | undefined;

  const updateStatus = () => {
    let next: NeonYjsStatus = 'connecting';
    if (
      outbox?.getStatus() === 'disconnected' ||
      openFailing ||
      streamStatus === 'offline' ||
      (streamWasLive && streamStatus !== 'live')
    ) {
      next = 'disconnected';
    } else if (streamStatus === 'live' && !catchingUp) {
      next = 'connected';
    }
    if (next === status) return;
    status = next;
    emit('status', { status });
  };

  // Lexical writes awareness on every selection change, so the list is replaced only when it differs.
  const notifyPeers = () => {
    const states = awareness.getStates();
    const next = [...peerRows]
      .filter(([id]) => states.has(id))
      .map(([id, row]) => ({ clientId: id, ...row }));
    const same =
      next.length === peers.length &&
      next.every(
        (peer, i) =>
          peer.clientId === peers[i]!.clientId &&
          peer.userId === peers[i]!.userId &&
          peer.canWrite === peers[i]!.canWrite
      );
    if (same) return;
    peers = next;
    for (const listener of peerListeners) listener();
  };

  const forgetPeers = (ids: number[]) => {
    for (const id of ids) peerRows.delete(id);
    removeAwarenessStates(awareness, ids, provider);
  };

  const applyAwarenessRow = (rowId: string, row: Record<string, unknown>) => {
    const id = Number(row.clientId);
    const update = bytesOf(row);
    if (!update || id === doc.clientID || typeof row.userId !== 'string') {
      return;
    }
    const states = decodeAwarenessStates(update);
    const drawable = states?.every(
      ([stateId, state]) => stateId === id && isCursorState(state)
    );
    if (!drawable) return;
    awarenessRowIds.set(rowId, id);
    peerRows.set(id, { userId: row.userId, canWrite: row.canWrite === true });
    try {
      applyAwarenessUpdate(awareness, update, provider);
    } catch {
      // A malformed row leaves the other peers in place.
    }
  };

  // `disconnect` destroys the awareness, which stops its own expiry timer even if Lexical connects again.
  const forgetQuietPeers = () => {
    const quietSince = Date.now() - outdatedTimeout;
    forgetPeers(
      [...peerRows.keys()].filter(
        (id) => (awareness.meta.get(id)?.lastUpdated ?? 0) <= quietSince
      )
    );
    notifyPeers();
  };

  const onAwarenessUpdate = (update: RawLiveUpdate) => {
    if (update.type === 'rows') {
      const before = new Set(peerRows.keys());
      awarenessRowIds = new Map();
      for (const { rowId, row } of update.rows) {
        applyAwarenessRow(rowId, row);
        before.delete(Number(row.clientId));
      }
      forgetPeers([...before]);
    } else {
      for (const change of update.changes) {
        if (change.type === 'upsert')
          applyAwarenessRow(change.rowId, change.row);
        if (change.type === 'remove') {
          const id = awarenessRowIds.get(change.rowId);
          awarenessRowIds.delete(change.rowId);
          if (id !== undefined) forgetPeers([id]);
        }
      }
    }
    notifyPeers();
  };

  const clearOwnAwareness = () => {
    void api
      .clearAwareness({ canvasId, clientId }, { keepalive: true })
      .catch(() => undefined);
  };

  const startSession = () => {
    let stopped = false;
    let synced = false;
    let catchUp: Promise<void> | null = null;
    let catchUpAgain = false;
    let held: Uint8Array[] = [];
    let stopYjs: (() => void) | undefined;
    let stopAwareness: (() => void) | undefined;
    let openTimer: ReturnType<typeof setTimeout> | undefined;
    let awarenessTimer: ReturnType<typeof setTimeout> | undefined;
    let lastAwarenessAt = 0;
    let awarenessInFlight = false;
    let awarenessPending = false;

    const wait = (ms: number) =>
      new Promise((resolve) => {
        openTimer = setTimeout(resolve, ms);
      });

    const open = async (
      attempt = 0
    ): Promise<ReadCanvasYjsCheckpoint | null> => {
      const readAt = Date.now();
      try {
        const result = await api.openYjs(canvasId);
        if (stopped) return null;
        openFailing = false;
        updateStatus();
        return { state: result, readAt };
      } catch (error) {
        if (stopped) return null;
        const reason = refusalOf(error);
        if (reason) {
          onDenied(reason);
          return null;
        }
        openFailing = true;
        updateStatus();
        await wait(openRetryDelay(attempt));
        return stopped ? null : open(attempt + 1);
      }
    };

    const holdCheckpoint = ({ state }: ReadCanvasYjsCheckpoint) => {
      if (state.yjsState) held.unshift(fromBase64(state.yjsState));
    };

    const applyHeld = () => {
      remoteEdits.apply(held);
      held = [];
    };

    const announceSync = () => {
      if (synced) return;
      synced = true;
      emit('sync', true);
    };

    /**
     * Compaction may have folded rows this doc never saw into the state, then pruned them from the log. Until
     * the state is read, every update is held. Without the pruned rows, Yjs applies what an update deletes but
     * not what it adds, so text that only moved looks erased.
     */
    const catchUpWithCheckpoint = () => {
      if (catchUp) {
        catchUpAgain = true;
        return;
      }
      catchingUp = true;
      updateStatus();
      catchUp = open().then((next) => {
        catchUp = null;
        if (!next || stopped) return;
        if (catchUpAgain) {
          catchUpAgain = false;
          catchUpWithCheckpoint();
          return;
        }
        holdCheckpoint(next);
        applyHeld();
        catchingUp = false;
        updateStatus();
        announceSync();
      });
    };

    const onYjsUpdate = (update: RawLiveUpdate, readAt: number) => {
      const isSnapshot = update.type === 'rows';
      const rows = isSnapshot
        ? update.rows
        : update.changes.filter((change) => change.type === 'upsert');
      const updates = inOrder(rows).flatMap(({ row }) => bytesOf(row) ?? []);
      if (
        isSnapshot &&
        (synced || Date.now() - readAt >= CHECKPOINT_STALE_MS)
      ) {
        catchUpWithCheckpoint();
      }
      held.push(...updates);
      if (catchingUp) return;
      applyHeld();
      if (isSnapshot) announceSync();
    };

    const scheduleAwareness = () => {
      if (stopped || awarenessTimer) return;
      const delay = lastAwarenessAt + AWARENESS_THROTTLE_MS - Date.now();
      if (delay <= 0) sendAwareness();
      else awarenessTimer = setTimeout(sendAwareness, delay);
    };

    const sendAwareness = () => {
      clearTimeout(awarenessTimer);
      awarenessTimer = undefined;
      if (stopped || awareness.getLocalState() === null) return;
      if (awarenessInFlight) {
        awarenessPending = true;
        return;
      }
      awarenessInFlight = true;
      awarenessPending = false;
      lastAwarenessAt = Date.now();
      void api
        .setAwareness({
          canvasId,
          clientId,
          update: toBase64(encodeAwarenessUpdate(awareness, [doc.clientID])),
        })
        .catch(() => undefined)
        .finally(() => {
          awarenessInFlight = false;
          if (awarenessPending && !stopped) {
            awarenessPending = false;
            scheduleAwareness();
          }
        });
    };

    const onLocalAwareness = (
      changes: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown
    ) => {
      if (origin === provider) return;
      const ids = [...changes.added, ...changes.updated, ...changes.removed];
      if (!ids.includes(doc.clientID)) return;
      if (awarenessInFlight) {
        awarenessPending = true;
        return;
      }
      scheduleAwareness();
    };

    // Renewing the local state bumps its clock, so peers keep it past their 30-second timeout.
    const heartbeat = setInterval(() => {
      const state = awareness.getLocalState();
      if (state !== null) awareness.setLocalState(state);
      forgetQuietPeers();
    }, AWARENESS_HEARTBEAT_MS);

    awareness.on('update', onLocalAwareness);
    awareness.on('change', notifyPeers);
    window.addEventListener('pagehide', clearOwnAwareness);

    if (canWrite) {
      outbox = createYjsOutbox({
        doc,
        remoteOrigin: provider,
        send: (batch, options) =>
          api
            .appendYjs(
              {
                canvasId,
                clientId,
                batchId: batch.batchId,
                update: toBase64(batch.update),
                ...(batch.seed && { seed: true }),
              },
              options
            )
            .then(
              () => 'sent' as const,
              (error: unknown) => {
                if (
                  error instanceof ORPCError &&
                  error.code === 'already_seeded'
                ) {
                  return 'seedRejected' as const;
                }
                const reason = refusalOf(error);
                if (reason) return { refused: reason };
                throw error;
              }
            ),
        onStatus: updateStatus,
        onSeedRejected,
        onRefused: onDenied,
      });
    }

    const onStreamRefused = (refusal: LiveStreamRefusal) => {
      if (!stopped) onDenied(STREAM_REFUSALS[refusal]);
    };

    // A checkpoint already read serves every connect, so Strict Mode's second connect costs no request.
    void (checkpoint ? Promise.resolve(checkpoint) : open()).then((opened) => {
      if (!opened || stopped) return;
      holdCheckpoint(opened);
      // It waits for the first rows. The editor removes a text node that is empty until they arrive, and with it
      // what they add to that node.
      stopYjs = openStream({
        stream: {
          kind: 'canvasYjs',
          canvasId,
          after: opened.state.yjsWatermark,
        },
        onStatus: (next) => {
          streamStatus = next;
          if (next === 'live') streamWasLive = true;
          updateStatus();
        },
        onUpdate: (update) => onYjsUpdate(update, opened.readAt),
        onRefused: onStreamRefused,
      });
      stopAwareness = openStream({
        stream: {
          kind: 'canvasAwareness',
          canvasId,
          since: new Date(Date.now() - outdatedTimeout),
        },
        onStatus: () => undefined,
        onUpdate: onAwarenessUpdate,
        onRefused: onStreamRefused,
      });
      sendAwareness();
    });

    return {
      stop() {
        stopped = true;
        clearTimeout(openTimer);
        clearTimeout(awarenessTimer);
        clearInterval(heartbeat);
        awareness.off('update', onLocalAwareness);
        awareness.off('change', notifyPeers);
        window.removeEventListener('pagehide', clearOwnAwareness);
        stopYjs?.();
        stopAwareness?.();
        outbox?.close();
        outbox = null;
      },
    };
  };

  const provider = {
    doc,
    /** For `CollaborationPlugin`. A failure in it stops the remote edits and reaches `onEditorError`. */
    syncCursors: createCursorSync((error) => remoteEdits.fail(error)),
    awareness: awareness as unknown as Provider['awareness'],
    connect() {
      if (session) return;
      clearTimeout(releaseTimer);
      streamStatus = 'connecting';
      streamWasLive = false;
      openFailing = false;
      catchingUp = false;
      session = startSession();
    },
    disconnect() {
      session?.stop();
      session = null;
      // Strict Mode reconnects at once, so the cursor is cleared only once that chance has passed.
      clearTimeout(releaseTimer);
      releaseTimer = setTimeout(() => {
        if (session) return;
        clearOwnAwareness();
        awareness.destroy();
      });
    },
    on(type: ProviderEvent, listener: (arg: never) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    off(type: ProviderEvent, listener: (arg: never) => void) {
      listeners.get(type)?.delete(listener);
    },
    getStatus: () => status,
    getPeers: () => peers,
    subscribePeers(listener: () => void) {
      peerListeners.add(listener);
      return () => {
        peerListeners.delete(listener);
      };
    },
    seed(write: () => void, onStored: () => void = () => {}) {
      if (outbox) {
        outbox.seed(write, onStored);
        return;
      }
      write();
      onStored();
    },
  };
  const remoteEdits = createRemoteEdits({
    doc,
    awareness,
    canWrite,
    origin: provider,
    onEditorError,
    onDiverged: () => {
      if (session) onDiverged();
    },
  });

  return provider as typeof provider & Provider;
}

export type NeonYjsProvider = ReturnType<typeof createNeonYjsProvider>;
