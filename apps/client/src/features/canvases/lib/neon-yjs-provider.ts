import type {
  AppendCanvasYjsInput,
  ClearCanvasAwarenessInput,
  LiveStream,
  OpenCanvasYjsResult,
  SetCanvasAwarenessInput,
} from '@conduit/contract';
import type { CollaborationPlugin } from '@lexical/react/LexicalCollaborationPlugin';
import { ORPCError } from '@orpc/client';
import type { ComponentProps } from 'react';
import {
  applyAwarenessUpdate,
  Awareness,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness';
import { applyUpdate, type Doc } from 'yjs';

import type { LiveStatus, RawLiveUpdate } from '@/services/messages/live';

import { createYjsOutbox, type YjsOutbox } from './yjs-outbox';

// `@lexical/yjs` is not a direct dependency, so its `Provider` type is read off the plugin that takes one.
type Provider = ReturnType<
  ComponentProps<typeof CollaborationPlugin>['providerFactory']
>;

export type CanvasYjsCheckpoint = Exclude<
  OpenCanvasYjsResult,
  { importing: true }
>;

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
}) => () => void;

/** Someone else on the canvas. `userId` and `canWrite` are set by the server, never by the peer. */
export type CanvasPeer = {
  clientId: number;
  userId: string;
  canWrite: boolean;
};

export type NeonYjsStatus = 'connecting' | 'connected' | 'disconnected';

type ProviderEvent = 'sync' | 'status' | 'update' | 'reload';

const IMPORT_RETRY_MS = 1000;
const AWARENESS_THROTTLE_MS = 100;
const AWARENESS_HEARTBEAT_MS = 10_000;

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

function deniedReasonOf(error: unknown) {
  if (!(error instanceof ORPCError)) return null;
  if (error.code === 'NOT_FOUND') return 'You can no longer open this canvas.';
  if (error.code === 'CANVAS_YJS_SIZE_LIMIT') {
    return 'This canvas is too large to edit.';
  }
  return null;
}

/**
 * The `Provider` that `@lexical/yjs` takes, syncing one canvas through Postgres and Neon Realtime.
 * `connect` reads the compacted state, then streams every update row after its watermark. Local edits go
 * out through the outbox, and cursors through `y-protocols` awareness rows.
 *
 * `checkpoint` is the state the opening already read, so the first `connect` skips one request.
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
}: {
  canvasId: string;
  doc: Doc;
  canWrite: boolean;
  checkpoint?: CanvasYjsCheckpoint;
  api: NeonYjsApi;
  openStream: OpenRawStream;
  onSeedRejected: () => void;
  onDenied: (reason: string) => void;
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

  let initial = checkpoint;
  let session: { stop: () => void } | null = null;
  let status: NeonYjsStatus = 'connecting';
  let streamStatus: LiveStatus = 'connecting';
  let streamWasLive = false;
  let outbox: YjsOutbox | null = null;

  let releaseTimer: ReturnType<typeof setTimeout> | undefined;

  const applyRemote = (update: Uint8Array) => {
    try {
      applyUpdate(doc, update, provider);
    } catch {
      // A row Yjs cannot decode carries nothing this doc can use.
    }
  };

  const updateStatus = () => {
    let next: NeonYjsStatus = 'connecting';
    if (streamStatus === 'live') {
      next =
        outbox?.getStatus() === 'disconnected' ? 'disconnected' : 'connected';
    } else if (streamWasLive || streamStatus === 'offline') {
      next = 'disconnected';
    } else if (outbox?.getStatus() === 'disconnected') {
      next = 'disconnected';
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
    awarenessRowIds.set(rowId, id);
    peerRows.set(id, { userId: row.userId, canWrite: row.canWrite === true });
    try {
      applyAwarenessUpdate(awareness, update, provider);
    } catch {
      // A malformed row leaves the other peers in place.
    }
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

  const startSession = () => {
    let stopped = false;
    let synced = false;
    let stopYjs: (() => void) | undefined;
    let stopAwareness: (() => void) | undefined;
    let openTimer: ReturnType<typeof setTimeout> | undefined;
    let awarenessTimer: ReturnType<typeof setTimeout> | undefined;
    let lastAwarenessAt = 0;

    const open = async (
      attempt: number
    ): Promise<CanvasYjsCheckpoint | null> => {
      try {
        const result = await api.openYjs(canvasId);
        if (!('importing' in result)) return result;
        await new Promise((resolve) => {
          openTimer = setTimeout(resolve, IMPORT_RETRY_MS);
        });
        return stopped ? null : open(attempt);
      } catch (error) {
        if (stopped) return null;
        const reason = deniedReasonOf(error);
        if (reason) {
          onDenied(reason);
          return null;
        }
        streamStatus = 'offline';
        updateStatus();
        await new Promise((resolve) => {
          openTimer = setTimeout(resolve, openRetryDelay(attempt));
        });
        return stopped ? null : open(attempt + 1);
      }
    };

    const applyCheckpoint = (state: CanvasYjsCheckpoint) => {
      if (state.yjsState) applyRemote(fromBase64(state.yjsState));
    };

    const onYjsUpdate = (update: RawLiveUpdate) => {
      if (update.type === 'rows') {
        for (const { row } of update.rows) {
          const bytes = bytesOf(row);
          if (bytes) applyRemote(bytes);
        }
        if (!synced) {
          synced = true;
          emit('sync', true);
          return;
        }
        // Compaction may have folded rows this doc missed while it was away into the state.
        void api
          .openYjs(canvasId)
          .then((result) => {
            if (!stopped && !('importing' in result)) applyCheckpoint(result);
          })
          .catch(() => undefined);
        return;
      }
      for (const change of update.changes) {
        if (change.type !== 'upsert') continue;
        const bytes = bytesOf(change.row);
        if (bytes) applyRemote(bytes);
      }
    };

    const sendAwareness = () => {
      clearTimeout(awarenessTimer);
      awarenessTimer = undefined;
      if (stopped || awareness.getLocalState() === null) return;
      lastAwarenessAt = Date.now();
      void api
        .setAwareness({
          canvasId,
          clientId,
          update: toBase64(encodeAwarenessUpdate(awareness, [doc.clientID])),
        })
        .catch(() => undefined);
    };

    const onLocalAwareness = (
      changes: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown
    ) => {
      if (origin === provider) return;
      const ids = [...changes.added, ...changes.updated, ...changes.removed];
      if (!ids.includes(doc.clientID) || awarenessTimer) return;
      const wait = lastAwarenessAt + AWARENESS_THROTTLE_MS - Date.now();
      if (wait <= 0) sendAwareness();
      else awarenessTimer = setTimeout(sendAwareness, wait);
    };

    // Renewing the local state bumps its clock, so peers keep it past their 30-second timeout.
    const heartbeat = setInterval(() => {
      const state = awareness.getLocalState();
      if (state !== null) awareness.setLocalState(state);
    }, AWARENESS_HEARTBEAT_MS);

    const clearOwnAwareness = () => {
      void api
        .clearAwareness({ canvasId, clientId }, { keepalive: true })
        .catch(() => undefined);
    };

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
                throw error;
              }
            ),
        onStatus: updateStatus,
        onSeedRejected,
      });
    }

    const first = initial;
    initial = undefined;
    void (first ? Promise.resolve(first) : open(0)).then((state) => {
      if (!state || stopped) return;
      applyCheckpoint(state);
      stopYjs = openStream({
        stream: { kind: 'canvasYjs', canvasId, after: state.yjsWatermark },
        onStatus: (next) => {
          streamStatus = next;
          if (next === 'live') streamWasLive = true;
          updateStatus();
        },
        onUpdate: onYjsUpdate,
      });
      stopAwareness = openStream({
        stream: { kind: 'canvasAwareness', canvasId },
        onStatus: () => undefined,
        onUpdate: onAwarenessUpdate,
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
        clearOwnAwareness();
      },
    };
  };

  const provider = {
    doc,
    awareness: awareness as unknown as Provider['awareness'],
    connect() {
      if (session) return;
      clearTimeout(releaseTimer);
      streamStatus = 'connecting';
      streamWasLive = false;
      session = startSession();
    },
    disconnect() {
      session?.stop();
      session = null;
      // Strict Mode reconnects at once. A provider still disconnected after that is gone for good.
      clearTimeout(releaseTimer);
      releaseTimer = setTimeout(() => {
        if (!session) awareness.destroy();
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
    markSeed() {
      outbox?.markSeed();
    },
  };

  return provider as typeof provider & Provider;
}

export type NeonYjsProvider = ReturnType<typeof createNeonYjsProvider>;
