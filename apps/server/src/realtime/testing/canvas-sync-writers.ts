import { applyUpdate, Doc, mergeUpdates } from 'yjs';

export type CanvasSyncBatch = {
  clientId: string;
  update: Uint8Array;
  editTimes: number[];
};

type Send = (batch: CanvasSyncBatch) => Promise<void>;

export function createCanvasSyncWriters(sends: Send[], intervalMs: number) {
  const replicas = sends.map((send) => ({ doc: new Doc(), send }));

  return replicas.map(({ doc, send }) => {
    const text = doc.getText('probe');
    const edits: { update: Uint8Array; madeAt: number }[] = [];
    let inFlight: Promise<void> | undefined;
    let lastFlushAt = -Infinity;

    doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (typeof origin !== 'number') return;
      edits.push({ update, madeAt: origin });
      for (const { doc: replica } of replicas) {
        if (replica !== doc) applyUpdate(replica, update);
      }
    });

    return {
      edit(value: string, madeAt: number) {
        doc.transact(() => text.insert(text.length, value), madeAt);
      },
      flush(now: number) {
        if (inFlight || !edits.length || now - lastFlushAt < intervalMs) return;
        const batch = edits.splice(0);
        lastFlushAt = now;
        inFlight = send({
          clientId: doc.clientID.toString(),
          update: mergeUpdates(batch.map(({ update }) => update)),
          editTimes: batch.map(({ madeAt }) => madeAt),
        }).finally(() => {
          inFlight = undefined;
        });
        return inFlight;
      },
      hasWork: () => Boolean(inFlight || edits.length),
      async close() {
        try {
          await inFlight;
        } finally {
          doc.destroy();
        }
      },
    };
  });
}
