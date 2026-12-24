import type { Binding } from '@lexical/yjs';
import type { Awareness } from 'y-protocols/awareness';
import {
  compareIDs,
  createDeleteSet,
  decodeUpdate,
  type Doc,
  type ID,
  mergeDeleteSets,
  type Transaction,
  UndoManager,
  type XmlText,
} from 'yjs';

import { createCaretFollower } from './canvas-caret-follow';
import { takeReplacement } from './canvas-extension';
import { findMoves } from './canvas-find-moves';
import { createMoveIndex } from './canvas-move-index';
import {
  changedLog,
  encodeEntry,
  logOf,
  type Mark,
  type Move,
  RECORD,
  REPAIR,
  toMoves,
  toStretches,
} from './canvas-move-log';
import {
  changedRows,
  findStranded,
  keepLetters,
  placeStranded,
  type Stranded,
} from './canvas-stranded-text';
import {
  isAfterText,
  isLive,
  offsetOf,
  removeIfEmpty,
  removeLetter,
  rowOf,
  splitRow,
  type Stretch,
  tidyRows,
} from './canvas-text-rows';
import { placeTypedText } from './canvas-typed-text';
import { createUndoFollower } from './canvas-undo-follow';
import { encodeDeletions } from './yjs-update-parts';

/** What the edits since the last repair left for the next one. */
type Unsettled = {
  /** Letters that two edits moved to different places. */
  moved: ID[];
  /** Letters that someone deleted while someone else moved them. */
  deleted: ID[];
  stranded: Stranded[];
  /** This person's caret followed the text, and peers have yet to hear of it. */
  caretMoved: boolean;
};

const settled = (): Unsettled => ({
  moved: [],
  deleted: [],
  stranded: [],
  caretMoved: false,
});

const deletionOf = ({ from, length }: Stretch) => {
  const deletion = createDeleteSet();
  deletion.clients.set(from.client, [{ clock: from.clock, len: length }]);
  return deletion;
};

/** Crossings settle within seconds, so older ones no longer matter. */
const MAX_REPLACED = 20;

/**
 * Settles edits that cross a move. Yjs cannot tell a move from a delete plus an insert, so on its own two
 * crossing Enters double the rest of the row, a deleted letter comes back, and a letter typed into the moved
 * text is lost.
 *
 * Every move is recorded in the document as a link from the old letter to the new one. A repair is a move
 * too, so two clients that repair the same crossing end up with the same single copy. A letter typed beside
 * moved text follows it, and so does this person's caret.
 */
export function trackTextMoves(
  doc: Doc,
  awareness: Awareness,
  canWrite: boolean
) {
  const log = logOf(doc);
  const index = createMoveIndex(doc);
  if (canWrite) placeTypedText(doc);
  const followCaret = createCaretFollower(awareness, index);
  const undo = createUndoFollower(doc, index);
  let unsettled = settled();
  /** Letters another copy replaced. Someone may be dropping that copy for this one at the same moment. */
  let replaced: Stranded[] = [];

  // These are set during a transaction and emptied before it ends.
  /** What the senders of the edit being applied deleted. */
  let sent: Transaction['deleteSet'][] = [];
  let unrecorded: (Move | Mark)[] = [];
  /** What this client deleted in the edit being applied. */
  let unsent: Stretch[] = [];

  const movesOf = (transaction: Transaction) => {
    if (transaction.origin instanceof UndoManager) {
      return undo.finish(transaction);
    }
    // The binding is the origin of every edit made in the editor.
    const { editor } = (transaction.origin ?? {}) as Partial<Binding>;
    // A restored version is new text. Linked to the old text, it would take in the edits that crossed it.
    if (editor && takeReplacement(editor)) return [];
    return findMoves(transaction);
  };

  const onLocalEdit = (transaction: Transaction) => {
    const { moved } = index.learn(transaction);
    unsettled.moved.push(...moved);
    index.erase([transaction.deleteSet]);
    unrecorded.push(...movesOf(transaction));
  };

  const onRemoteEdit = (transaction: Transaction) => {
    const { moved, deleted, erased } = index.learn(transaction);
    unsettled.moved.push(...moved);
    unsettled.deleted.push(...deleted);
    // Nobody else can tell it from a move that crossed another one.
    for (const letters of toStretches(erased)) {
      unrecorded.push({ kind: 'erased', ...letters });
    }
    // Nothing in a document that just opened is this person's to save.
    if (transaction.beforeState.size > 0) {
      const { stranded } = unsettled;
      const rows = changedRows(transaction);
      for (const row of rows) {
        stranded.push(...findStranded(row, transaction, sent, index));
      }
      if (followCaret(stranded, transaction)) {
        unsettled.caretMoved = true;
      }
    }
    // A repair has no sender. What it deletes, it deletes on purpose.
    index.erase(transaction.local ? [transaction.deleteSet] : sent);
    sent = [];
    if (changedLog(transaction)) {
      const isLost = ({ ids }: Stranded) =>
        ids.some((id) => index.settle(id).isLost);
      unsettled.stranded.push(...replaced.filter(isLost));
      replaced = replaced.filter((letters) => !isLost(letters));
    }
  };

  doc.on('beforeTransaction', (transaction: Transaction) => {
    if (canWrite && transaction.origin instanceof UndoManager) {
      undo.prepare(transaction.origin, transaction);
    }
  });

  // Runs before the binding applies the edit and before Yjs discards the text of deleted rows.
  doc.on('beforeObserverCalls', (transaction: Transaction) => {
    if (!canWrite) return;
    // A repair strands text and moves the caret as someone else's edit does.
    if (transaction.local && transaction.origin !== REPAIR) {
      onLocalEdit(transaction);
    } else {
      onRemoteEdit(transaction);
    }
  });

  // A peer that saw only the deletion would drop its own copy, so the record has to travel with the move. The
  // outbox sends updates from one tick in one batch.
  doc.on('afterTransaction', (transaction: Transaction) => {
    if (unsent.length > 0) {
      // The outbox skips a remote transaction, so what this client deleted in one goes out as an update of its own.
      const update = encodeDeletions(mergeDeleteSets(unsent.map(deletionOf)));
      unsent = [];
      doc.emit('update', [update, REPAIR, doc, transaction]);
    }
    if (unrecorded.length === 0) return;
    const entries = unrecorded;
    unrecorded = [];
    doc.transact(() => log.push(entries.map(encodeEntry)), RECORD);
  });

  const remember = (letters: Stranded[]) => {
    replaced = [...replaced, ...letters].slice(-MAX_REPLACED);
  };

  /**
   * Row breaks that crossed another one and got lost. When two people split a row at different places, the one
   * copy that stays of the letters after both breaks can be in the row that starts at the first break. The row
   * from the second break is then empty. The last break comes first, so each one leaves the letters of the next
   * in place.
   */
  const findLostSplits = (crossed: ReturnType<typeof index.settle>[]) => {
    const seen = new Set<XmlText>();
    const lost: { keep: ID; gone: ID; at: number }[] = [];
    for (const { keep, trail } of crossed) {
      if (!keep) continue;
      const kept = rowOf(doc, keep);
      for (const id of trail) {
        // Only the person who made the break makes it again, or everyone would add a row.
        if (id.client !== doc.clientID) continue;
        const row = rowOf(doc, id);
        if (!row || row === kept || seen.has(row)) continue;
        if (row._item?.deleted !== false || row.parent !== kept?.parent) {
          continue;
        }
        const before = index.findBefore(trail[0]!);
        if (!before?.keep || rowOf(doc, before.keep) !== kept) continue;
        // A row starts at its break, so the letter before the break never was in it.
        const wasThere = [
          ...before.trail,
          ...index.originsOf(before.keep),
        ].some((one) => rowOf(doc, one) === row);
        if (wasThere) continue;
        if (!isAfterText(doc, id)) continue;
        seen.add(row);
        // Two people who split at the same place made one break.
        if (lost.some((one) => compareIDs(one.keep, keep))) continue;
        lost.push({ keep, gone: id, at: offsetOf(doc, keep) });
      }
    }
    return lost.sort((a, b) => b.at - a.at);
  };

  const settleCopies = (
    { moved, deleted }: Unsettled,
    transaction: Transaction
  ) => {
    // Deciding before deleting anything, since each decision looks at what is still there.
    const erased = deleted.map(index.settle);
    const crossed = moved.map(index.settle);
    const gone = [
      ...erased,
      ...crossed.filter(({ wasErased }) => wasErased),
    ].flatMap(({ keep, extra }) => (keep ? [keep, ...extra] : extra));
    for (const id of gone) removeLetter(id, transaction);
    // A copy that already went down with its row counts too. Its author may be putting it back right now.
    index.erase(gone.map((from) => deletionOf({ from, length: 1 })));
    const links = new Map<string, [ID, ID]>();
    const dropped: ID[] = [];
    const doubled = new Set<XmlText>();
    for (const { keep, extra } of crossed) {
      for (const id of extra) {
        const wasLive = isLive(doc, id);
        const isOwn = id.client === doc.clientID;
        removeLetter(id, transaction);
        if (keep && wasLive && isOwn) dropped.push(id);
        if (isOwn && index.isRecreated(id)) doubled.add(rowOf(doc, id)!);
        // Only its author can tell that a copy went down with its row.
        if (keep && (wasLive || isOwn)) {
          links.set(`${id.client}:${id.clock}`, [id, keep]);
        }
      }
    }
    remember(keepLetters(dropped, doc));
    // Someone else brought the same row back.
    for (const row of doubled) removeIfEmpty(row);
    const lost = findLostSplits(crossed);
    const split = lost.flatMap(({ keep, gone }) =>
      undo.remake(rowOf(doc, gone)!._item!.id, transaction, () =>
        splitRow(keep, gone, transaction)
      )
    );
    return toMoves([...links.values(), ...split]);
  };

  const settleStranded = ({ stranded }: Unsettled, transaction: Transaction) =>
    // Back to front, so two stretches typed after the same letter keep their order.
    stranded.reverse().flatMap((letters) => {
      const rest = letters.ids.flatMap((id, i) =>
        index.linksFrom(id).length > 0 && !index.settle(id).isLost
          ? []
          : [{ id, text: letters.text[i] }]
      );
      if (rest.length < letters.ids.length) {
        remember([letters]);
      }
      if (rest.length === 0) return [];
      const ids = rest.map(({ id }) => id);
      const text = rest.map((letter) => letter.text).join('');
      return placeStranded({ ...letters, ids, text }, transaction, index);
    });

  return {
    /**
     * Call it with remote updates, in the transaction that just applied them. Returns what it took out to keep the
     * rows as the binding needs them.
     */
    receive(updates: Uint8Array[], transaction: Transaction) {
      const removed = tidyRows(transaction);
      if (canWrite) {
        sent = updates.map((update) => decodeUpdate(update).ds);
        unsent = [...removed.letters, ...removed.nodes];
        for (const letters of removed.letters) {
          unrecorded.push({ kind: 'homeless', ...letters });
        }
      }
      return removed;
    },
    hasRepairs: () => {
      const { moved, deleted, stranded, caretMoved } = unsettled;
      return moved.length + deleted.length + stranded.length > 0 || caretMoved;
    },
    /** Settles what the last remote edit crossed. The editor has to have committed that edit. */
    repair() {
      const current = unsettled;
      unsettled = settled();
      if (current.caretMoved && awareness.getLocalState()) {
        awareness.setLocalState(awareness.getLocalState());
      }
      doc.transact((transaction) => {
        let moves: Move[];
        if (current.moved.length + current.deleted.length > 0) {
          // Stranded text waits for the repair after this one, when the extra copies are gone.
          unsettled.stranded = current.stranded;
          moves = settleCopies(current, transaction);
        } else {
          moves = settleStranded(current, transaction);
        }
        if (moves.length > 0) log.push(moves.map(encodeEntry));
        tidyRows(transaction);
      }, REPAIR);
    },
  };
}
