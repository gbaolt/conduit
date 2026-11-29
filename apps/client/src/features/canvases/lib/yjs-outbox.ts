import { CANVAS_YJS_UPDATE_MAX_BYTES } from '@conduit/contract';
import { type Doc, mergeUpdates } from 'yjs';

export type YjsBatch = { batchId: string; update: Uint8Array; seed?: true };

/** `seedRejected` means another client's seed landed first. Any other failure throws and is retried. */
export type YjsBatchResult = 'sent' | 'seedRejected';

export type YjsOutboxStatus = 'connected' | 'disconnected';

const FLUSH_MS = 50;
/** One failed attempt can be a blip, so only a second one in a row pauses the editor. */
const FAILURES_BEFORE_DISCONNECTED = 2;
/** Browsers drop a `keepalive` request whose body passes 64 KB, and base64 grows the update by a third. */
const KEEPALIVE_MAX_BYTES = 45_000;
/** A closed outbox gives up after this many failures in a row, so a canvas left offline does not retry forever. */
const CLOSED_ATTEMPTS = 10;

const retryDelay = (failures: number) =>
  Math.min(5000, 250 * 2 ** (failures - 1));

/**
 * Sends the doc's local edits to the server. Updates whose origin is not `remoteOrigin` are merged into
 * one batch every 50 ms, with one batch in flight. A failed batch is retried with the same `batchId`, so
 * the server stores it once.
 */
export function createYjsOutbox({
  doc,
  remoteOrigin,
  send,
  onStatus,
  onSeedRejected,
}: {
  doc: Doc;
  remoteOrigin: unknown;
  send: (
    batch: YjsBatch,
    options: { keepalive: boolean }
  ) => Promise<YjsBatchResult>;
  onStatus: (status: YjsOutboxStatus) => void;
  onSeedRejected: () => void;
}) {
  let pending: Uint8Array[] = [];
  const queue: YjsBatch[] = [];
  let sending = false;
  let seedNext = false;
  let failures = 0;
  let closed = false;
  let stopped = false;
  let status: YjsOutboxStatus = 'connected';
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  const setStatus = (next: YjsOutboxStatus) => {
    if (next === status) return;
    status = next;
    onStatus(next);
  };

  const formBatches = () => {
    while (pending.length > 0) {
      let size = 0;
      let count = 0;
      while (count < pending.length) {
        size += pending[count]!.byteLength;
        if (count > 0 && size > CANVAS_YJS_UPDATE_MAX_BYTES) break;
        count++;
      }
      const updates = pending.slice(0, count);
      pending = pending.slice(count);
      const batch: YjsBatch = {
        batchId: crypto.randomUUID(),
        update: updates.length === 1 ? updates[0]! : mergeUpdates(updates),
      };
      if (seedNext) {
        batch.seed = true;
        seedNext = false;
      }
      queue.push(batch);
    }
  };

  const sendHead = () => {
    const batch = queue[0];
    if (stopped || sending || !batch) return;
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
        queue.shift();
        if (queue.length > 0) sendHead();
        else if (closed) stop();
        else schedule();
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
    clearTimeout(flushTimer);
    flushTimer = undefined;
    if (sending || queue.length > 0) return;
    formBatches();
    sendHead();
  };

  function schedule() {
    if (stopped || flushTimer || pending.length === 0) return;
    flushTimer = setTimeout(flush, FLUSH_MS);
  }

  const onUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === remoteOrigin) return;
    pending.push(update);
    if (!sending && queue.length === 0) schedule();
  };

  /**
   * Sends every unconfirmed batch again with `keepalive`, so it can land after the page unloads. The queue
   * keeps them, since a page restored from the back-forward cache never unloaded.
   */
  const flushOnPageHide = () => {
    clearTimeout(flushTimer);
    flushTimer = undefined;
    formBatches();
    for (const batch of queue) {
      void send(batch, {
        keepalive: batch.update.byteLength < KEEPALIVE_MAX_BYTES,
      }).catch(() => undefined);
    }
    sendHead();
  };

  function stop() {
    stopped = true;
    clearTimeout(flushTimer);
    clearTimeout(retryTimer);
    doc.off('update', onUpdate);
    window.removeEventListener('pagehide', flushOnPageHide);
  }

  doc.on('update', onUpdate);
  window.addEventListener('pagehide', flushOnPageHide);

  return {
    markSeed() {
      seedNext = true;
    },
    getStatus: () => status,
    close() {
      if (closed) return;
      closed = true;
      doc.off('update', onUpdate);
      window.removeEventListener('pagehide', flushOnPageHide);
      formBatches();
      if (queue.length === 0) stop();
      else sendHead();
    },
  };
}

export type YjsOutbox = ReturnType<typeof createYjsOutbox>;
