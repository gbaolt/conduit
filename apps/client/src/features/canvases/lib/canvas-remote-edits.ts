import type { Awareness } from 'y-protocols/awareness';
import { applyUpdate, type Doc, transact, XmlText, YTextEvent } from 'yjs';

import { keepCaretBehindText } from './canvas-caret-follow';
import { trackOwnChanges } from './canvas-own-changes';
import { trackTextMoves } from './canvas-text-moves';
import { tidyRows } from './canvas-text-rows';
import { putInsertsFirst } from './canvas-yjs-internals';

/** One crossing settles in two or three repairs. More than this means they undo each other. */
const MAX_REPAIRS_PER_EDIT = 10;

/** Writers settle most crossings within this time, and then a viewer shows what they show. */
const DIVERGED_MS = 1000;

/**
 * Feeds other people's edits to the editor bound to `doc`. A writer also settles the ones that cross a local edit. A
 * viewer changes nothing for others, and only checks that it still shows what the writers do.
 */
export function createRemoteEdits({
  doc,
  awareness,
  canWrite,
  origin,
  onEditorError,
  onDiverged,
}: {
  doc: Doc;
  awareness: Awareness;
  canWrite: boolean;
  /** The transaction origin that marks an edit as remote. */
  origin: unknown;
  /** Called once, for the first failure. The editor gets no edit after it. */
  onEditorError: (error: unknown) => void;
  /** Called once, when a viewer shows something else than the writers do. The editor gets no edit after it. */
  onDiverged: () => void;
}) {
  keepCaretBehindText(awareness);
  const moves = canWrite ? trackTextMoves(doc, awareness) : null;
  const ownChanges = canWrite ? null : trackOwnChanges(doc);
  let divergedTimer: ReturnType<typeof setTimeout> | undefined;
  let waiting: Uint8Array[] = [];
  let state: 'idle' | 'committing' | 'failed' = 'idle';

  const fail = (error: unknown) => {
    if (state === 'failed') return;
    state = 'failed';
    onEditorError(error);
  };

  // The binding starts to listen later than this, so it reads the changed order.
  doc.get('root', XmlText).observeDeep((events) => {
    for (const event of events) {
      if (event instanceof YTextEvent) putInsertsFirst(event);
    }
  });

  const checkDiverged = () => {
    if (divergedTimer || !ownChanges?.haveDiverged()) return;
    divergedTimer = setTimeout(() => {
      divergedTimer = undefined;
      if (state === 'failed' || !ownChanges.haveDiverged()) return;
      state = 'failed';
      onDiverged();
    }, DIVERGED_MS);
  };

  /**
   * Runs one edit, waits for the editor to commit it, runs the repairs it needs in the same way, and only then
   * lets the next edit in. The editor commits in a microtask queued during the edit, so one queued after the
   * edit runs once the commit is done. An edit or a repair that came sooner would work on nodes the commit
   * removes.
   */
  const commit = (edit: () => void, repairsLeft = MAX_REPAIRS_PER_EDIT) => {
    state = 'committing';
    try {
      edit();
    } catch (error) {
      fail(error);
      return;
    }
    queueMicrotask(() => {
      if (state === 'failed') return;
      const repair = moves?.nextRepair();
      if (!repair) {
        state = 'idle';
        checkDiverged();
        apply([]);
      } else if (repairsLeft > 0) {
        commit(repair, repairsLeft - 1);
      } else {
        fail(
          new Error('Repairs to crossing canvas edits keep undoing each other.')
        );
      }
    });
  };

  /** Applies the updates in one transaction, now or together with others once the current edit is done. */
  const apply = (updates: Uint8Array[]) => {
    waiting.push(...updates);
    if (state !== 'idle' || waiting.length === 0) return;
    const batch = waiting;
    waiting = [];
    commit(() =>
      transact(
        doc,
        (transaction) => {
          const applied = batch.filter((update) => {
            try {
              applyUpdate(doc, update, origin);
              return true;
            } catch {
              // A row Yjs cannot decode carries nothing this doc can use.
              return false;
            }
          });
          const removed = tidyRows(transaction);
          moves?.receive(applied, removed);
          ownChanges?.receive(applied, removed);
        },
        origin,
        false
      )
    );
  };

  return {
    apply,
    /** Stops an editor that cannot go on from this doc. */
    fail,
  };
}
