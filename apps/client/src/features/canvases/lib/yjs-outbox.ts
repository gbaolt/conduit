import {
  CANVAS_YJS_UPDATE_MAX_BYTES,
  maxCanvasYjsUpdateBytes,
} from '@conduit/contract';
import { type Doc, mergeUpdates } from 'yjs';

import { splitUpdate } from './yjs-update-parts';

export type YjsBatch = { batchId: string; update: Uint8Array; seed?: true };

/**
 * `seedRejected` means another client's seed landed first. `refused` means the server will never take
 * this batch. Any other failure throws and is retried.
 */
export type YjsBatchResult = 'sent' | 'seedRejected' | { refused: string };

export type YjsOutboxStatus = 'connected' | 'disconnected';

/** What one step of code changed, such as an edit and the record of what it moved. */
type PendingEdit = { updates: Uint8Array[]; seed: boolean };

/** One failed attempt can be a blip, so only a second one in a row pauses the editor. */
const FAILURES_BEFORE_DISCONNECTED = 2;
/** Browsers drop a `keepalive` request whose body passes 64 KB, and base64 grows the update by a third. */
const KEEPALIVE_MAX_BYTES = 45_000;
/** A closed outbox gives up after this many failures in a row, so a canvas left offline does not retry forever. */
const CLOSED_ATTEMPTS = 10;
const TOO_LARGE_REASON =
  'An edit is too large to save. Reload to keep editing.';
/** A reload seeds the same text again, so it cannot help. */
const SEED_TOO_LARGE_REASON = 'This canvas is too large to edit.';

const retryDelay = (failures: number) =>
  Math.min(5000, 250 * 2 ** (failures - 1));

/**
 * Sends the doc's local edits to the server. Updates whose origin is not `remoteOrigin` are merged into
 * one batch every 50 ms, with one batch in flight. A failed batch is retried with the same `batchId`, so
 * the server stores it once.
 *
 * An edit larger than the server takes goes out in parts. One that has no place to cut is the last to be looked at,
 * since every later edit builds on it and peers could not apply them without it. A seed always goes out whole, and the
 * server takes a larger one. Its first part would claim the canvas, and a tab that left then would keep everyone
 * else from seeding the rest.
 */
export function createYjsOutbox({
  doc,
  remoteOrigin,
  send,
  onStatus,
  onSeedRejected,
  onRefused,
}: {
  doc: Doc;
  remoteOrigin: unknown;
  send: (
    batch: YjsBatch,
    options: { keepalive: boolean }
  ) => Promise<YjsBatchResult>;
  onStatus: (status: YjsOutboxStatus) => void;
  onSeedRejected: () => void;
  onRefused: (reason: string) => void;
}) {
  let pending: PendingEdit[] = [];
  let current: PendingEdit | null = null;
  let queue: YjsBatch[] = [];
  let sending = false;
  let seeding = false;
  let onSeedStored = () => {};
  let failures = 0;
  let closed = false;
  let stopped = false;
  let status: YjsOutboxStatus = 'connected';
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  const setStatus = (next: YjsOutboxStatus) => {
    if (next === status) return;
    status = next;
    onStatus(next);
  };

  const refuse = (reason: string) => {
    stop();
    onRefused(reason);
  };

  /** Moves pending updates into batches, never merging the seed with another edit. False once the outbox stopped. */
  const formBatches = () => {
    while (pending.length > 0) {
      const { seed } = pending[0]!;
      let size = 0;
      let count = 0;
      while (count < pending.length && pending[count]!.seed === seed) {
        for (const { byteLength } of pending[count]!.updates)
          size += byteLength;
        if (count > 0 && size > maxCanvasYjsUpdateBytes(seed)) break;
        count++;
      }
      const updates = pending.slice(0, count).flatMap((edit) => edit.updates);
      pending = pending.slice(count);
      const update = updates.length === 1 ? updates[0]! : mergeUpdates(updates);
      let parts: Uint8Array[] | null = [update];
      if (update.byteLength > maxCanvasYjsUpdateBytes(seed)) {
        parts = seed ? null : splitUpdate(update, CANVAS_YJS_UPDATE_MAX_BYTES);
      }
      if (!parts) {
        // The edits before it still go out, as they do when the canvas closes.
        closed = true;
        pending = [];
        doc.off('update', onUpdate);
        if (queue.length === 0) stop();
        onRefused(seed ? SEED_TOO_LARGE_REASON : TOO_LARGE_REASON);
        break;
      }
      for (const part of parts) {
        queue.push({
          batchId: crypto.randomUUID(),
          update: part,
          ...(seed && { seed: true }),
        });
      }
    }
    return !stopped;
  };

  const sendHead = () => {
    const batch = queue[0];
    if (stopped || sending || !batch) return;
    clearTimeout(retryTimer);
    retryTimer = undefined;
    sending = true;
    send(batch, { keepalive: false }).then(
      (result) => {
        sending = false;
        if (stopped) return;
        failures = 0;
        setStatus('connected');
        if (result === 'seedRejected') {
          stop();
          onSeedRejected();
          return;
        }
        if (result !== 'sent') {
          refuse(result.refused);
          return;
        }
        // A page hide can have merged this batch into the one that now heads the queue.
        if (queue[0] === batch) queue.shift();
        if (batch.seed) onSeedStored();
        if (queue.length > 0) sendHead();
        else if (pending.length > 0) flush();
        else if (closed) stop();
      },
      () => {
        sending = false;
        if (stopped) return;
        failures++;
        if (closed && failures >= CLOSED_ATTEMPTS) {
          stop();
          return;
        }
        if (failures >= FAILURES_BEFORE_DISCONNECTED) {
          setStatus('disconnected');
        }
        retryTimer = setTimeout(sendHead, retryDelay(failures));
      }
    );
  };

  const flush = () => {
    if (stopped || sending || queue.length > 0) return;
    if (formBatches()) sendHead();
  };

  const onUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === remoteOrigin) return;
    if (current && current === pending.at(-1) && current.seed === seeding) {
      current.updates.push(update);
    } else {
      current = { updates: [update], seed: seeding };
      pending.push(current);
      queueMicrotask(() => {
        current = null;
      });
    }
    // Not at once, so an edit and the record of what it moved go out together.
    if (!sending && queue.length === 0) queueMicrotask(flush);
  };

  /**
   * Sends the unconfirmed edits again with `keepalive`, so they can land after the page unloads. They go as
   * one batch that starts at the oldest, because the server may store requests in any order, and a row that
   * lands without the one before it deletes text on every other screen and inserts nothing. Edits past the
   * `keepalive` limit wait in the queue, which a page restored from the back-forward cache sends on.
   *
   * A seed is never merged and nothing past it goes, because a rejected seed means the later edits build on
   * a doc that lost.
   */
  const flushOnPageHide = () => {
    if (!formBatches()) return;
    let batch = queue[0];
    if (!batch) return;
    let size = batch.update.byteLength;
    let count = 1;
    while (!batch.seed && count < queue.length && !queue[count]!.seed) {
      size += queue[count]!.update.byteLength;
      if (size >= KEEPALIVE_MAX_BYTES) break;
      count++;
    }
    if (count > 1) {
      const updates = queue.slice(0, count).map((entry) => entry.update);
      batch = { batchId: crypto.randomUUID(), update: mergeUpdates(updates) };
      queue = [batch, ...queue.slice(count)];
    }
    void send(batch, {
      keepalive: batch.update.byteLength < KEEPALIVE_MAX_BYTES,
    }).catch(() => undefined);
    sendHead();
  };

  /** A retry waiting out its backoff goes as soon as the browser is back online. */
  const retryOnOnline = () => {
    if (retryTimer === undefined || sending) return;
    sendHead();
  };

  function stop() {
    stopped = true;
    clearTimeout(retryTimer);
    doc.off('update', onUpdate);
    window.removeEventListener('pagehide', flushOnPageHide);
    window.removeEventListener('online', retryOnOnline);
  }

  doc.on('update', onUpdate);
  window.addEventListener('pagehide', flushOnPageHide);
  window.addEventListener('online', retryOnOnline);

  return {
    /**
     * Marks only the updates `write` makes while it runs, so a seed that writes nothing arms nothing. Calls `onStored`
     * once the server has the seed. Until then someone else's can win, and what is typed on this one would be lost.
     */
    seed(write: () => void, onStored: () => void = () => {}) {
      onSeedStored = onStored;
      seeding = true;
      try {
        write();
      } finally {
        seeding = false;
      }
      if (!pending.some(({ seed }) => seed)) onStored();
    },
    getStatus: () => status,
    close() {
      if (closed) return;
      closed = true;
      doc.off('update', onUpdate);
      window.removeEventListener('pagehide', flushOnPageHide);
      if (!formBatches()) return;
      if (queue.length === 0) stop();
      else sendHead();
    },
  };
}

export type YjsOutbox = ReturnType<typeof createYjsOutbox>;
