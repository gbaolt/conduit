import { CANVAS_YJS_UPDATE_MAX_BYTES } from '@conduit/contract';
import { type Doc, mergeUpdates } from 'yjs';

export type YjsBatch = { batchId: string; update: Uint8Array; seed?: true };

/**
 * `seedRejected` means another client's seed landed first. `refused` means the server will never take
 * this batch. Any other failure throws and is retried.
 */
export type YjsBatchResult = 'sent' | 'seedRejected' | { refused: string };

export type YjsOutboxStatus = 'connected' | 'disconnected';

type PendingUpdate = { update: Uint8Array; seed: boolean };

const FLUSH_MS = 50;
/** One failed attempt can be a blip, so only a second one in a row pauses the editor. */
const FAILURES_BEFORE_DISCONNECTED = 2;
/** Browsers drop a `keepalive` request whose body passes 64 KB, and base64 grows the update by a third. */
const KEEPALIVE_MAX_BYTES = 45_000;
/** A closed outbox gives up after this many failures in a row, so a canvas left offline does not retry forever. */
const CLOSED_ATTEMPTS = 10;
const TOO_LARGE_REASON =
  'An edit is too large to save. Reload to keep editing.';

const retryDelay = (failures: number) =>
  Math.min(5000, 250 * 2 ** (failures - 1));

/**
 * Sends the doc's local edits to the server. Updates whose origin is not `remoteOrigin` are merged into
 * one batch every 50 ms, with one batch in flight. A failed batch is retried with the same `batchId`, so
 * the server stores it once.
 *
 * A Yjs update cannot be cut into smaller valid updates, so one larger than the server takes stops the
 * outbox. Every later edit builds on it, and peers could not apply them without it.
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
  let pending: PendingUpdate[] = [];
  const queue: YjsBatch[] = [];
  let sending = false;
  let seeding = false;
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

  const refuse = (reason: string) => {
    stop();
    onRefused(reason);
  };

  /** Moves pending updates into batches, never merging the seed with another edit. False once refused. */
  const formBatches = () => {
    while (pending.length > 0) {
      const { seed } = pending[0]!;
      let size = 0;
      let count = 0;
      while (count < pending.length && pending[count]!.seed === seed) {
        size += pending[count]!.update.byteLength;
        if (count > 0 && size > CANVAS_YJS_UPDATE_MAX_BYTES) break;
        count++;
      }
      const updates = pending.slice(0, count).map((entry) => entry.update);
      pending = pending.slice(count);
      const update = updates.length === 1 ? updates[0]! : mergeUpdates(updates);
      if (update.byteLength > CANVAS_YJS_UPDATE_MAX_BYTES) {
        refuse(TOO_LARGE_REASON);
        return false;
      }
      queue.push({
        batchId: crypto.randomUUID(),
        update,
        ...(seed && { seed: true }),
      });
    }
    return true;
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
        queue.shift();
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
    clearTimeout(flushTimer);
    flushTimer = undefined;
    if (sending || queue.length > 0) return;
    if (formBatches()) sendHead();
  };

  function schedule() {
    if (stopped || flushTimer || pending.length === 0) return;
    flushTimer = setTimeout(flush, FLUSH_MS);
  }

  const onUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === remoteOrigin) return;
    pending.push({ update, seed: seeding });
    if (!sending && queue.length === 0) {
      if (seeding) schedule();
      else flush();
    }
  };

  /**
   * Sends the unconfirmed batches again with `keepalive`, so they can land after the page unloads. The
   * queue keeps them, since a page restored from the back-forward cache never unloaded. Nothing past an
   * unconfirmed seed goes, because a rejected seed means the later edits build on a doc that lost.
   */
  const flushOnPageHide = () => {
    clearTimeout(flushTimer);
    flushTimer = undefined;
    if (!formBatches()) return;
    const seedAt = queue.findIndex((batch) => batch.seed);
    const sendable = seedAt === -1 ? queue : queue.slice(0, seedAt + 1);
    for (const batch of sendable) {
      void send(batch, {
        keepalive: batch.update.byteLength < KEEPALIVE_MAX_BYTES,
      }).catch(() => undefined);
    }
    sendHead();
  };

  /** A retry waiting out its backoff goes as soon as the browser is back online. */
  const retryOnOnline = () => {
    if (retryTimer === undefined || sending) return;
    sendHead();
  };

  function stop() {
    stopped = true;
    clearTimeout(flushTimer);
    clearTimeout(retryTimer);
    doc.off('update', onUpdate);
    window.removeEventListener('pagehide', flushOnPageHide);
    window.removeEventListener('online', retryOnOnline);
  }

  doc.on('update', onUpdate);
  window.addEventListener('pagehide', flushOnPageHide);
  window.addEventListener('online', retryOnOnline);

  return {
    /** Marks only the updates `write` makes while it runs, so a seed that writes nothing arms nothing. */
    seed(write: () => void) {
      seeding = true;
      try {
        write();
      } finally {
        seeding = false;
      }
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
