import type { Binding } from '@lexical/yjs';
import type { Awareness } from 'y-protocols/awareness';
import {
  compareIDs,
  createID,
  decodeUpdate,
  type Doc,
  getItem,
  getState,
  type ID,
  Item,
  iterateDeletedStructs,
  type Map as YMap,
  type Transaction,
  UndoManager,
  type XmlText,
} from 'yjs';

import { createCaretFollower } from './canvas-caret-follow';
import { cutsOf, encodeCut, readOldCuts } from './canvas-cut-log';
import { findMoves } from './canvas-find-moves';
import { createMoveIndex } from './canvas-move-index';
import {
  changedLog,
  encodeEntry,
  logOf,
  type Mark,
  type Move,
  readNewNotes,
  RECORD,
  REPAIR,
  toMoves,
  toStretches,
  type UndoNote,
} from './canvas-move-log';
import { takeReplacement } from './canvas-replacement';
import {
  changedRows,
  findStranded,
  findUnplaced,
  keepLetters,
  placeStranded,
  type Stranded,
} from './canvas-stranded-text';
import { createOrderKeeper, type Misplaced } from './canvas-text-order';
import {
  deleteSetOf,
  findOvertaken,
  findOvertaking,
  idAt,
  insertedBy,
  isAfterText,
  isFromBreak,
  isLive,
  isTextNode,
  joinStretches,
  moveBehind,
  moveInFront,
  offsetOf,
  type Overtaken,
  type Overtaking,
  removeIfEmpty,
  removeLetters,
  rowOf,
  splitRow,
  type Stretch,
  stretchesOf,
  textOf,
  tidyRows,
  type Untidy,
  without,
} from './canvas-text-rows';
import { placeTypedText } from './canvas-typed-text';
import { createUndoFollower } from './canvas-undo-follow';
import { createPlaceLog } from './canvas-undo-places';
import { addToClosed, changeOrigin } from './canvas-yjs-internals';
import { encodeDeletions } from './yjs-update-parts';

/** What the edits since the last repair left for the next one. */
type Unsettled = {
  /** Letters that two edits moved to different places. */
  moved: ID[];
  /** Letters that someone deleted while someone else moved them. */
  deleted: ID[];
  /** Letters that were taken out for a cut, or whose cut someone took back. */
  released: Stretch[];
  stranded: Stranded[];
  overtaken: Overtaken[];
  overtaking: Overtaking[];
  /** Letters that crossing edits put in another order. */
  misplaced: Misplaced | null;
  /** This person's caret followed the text, and peers have yet to hear of it. */
  caretMoved: boolean;
};

const nothingUnsettled = (): Unsettled => ({
  moved: [],
  deleted: [],
  released: [],
  stranded: [],
  overtaken: [],
  overtaking: [],
  misplaced: null,
  caretMoved: false,
});

/** The origin of an edit that no undo manager tracks. */
const JOIN = Symbol('canvas-join');

/**
 * Whether an edit only took out text nodes. Lexical does that by itself when it joins two like ones that crossing
 * edits put side by side. A person can not, since a node goes with its letters.
 */
const isJoin = (transaction: Transaction) => {
  const { doc, deleteSet } = transaction;
  if (deleteSet.clients.size === 0) return false;
  if (insertedBy(doc.clientID, transaction).length > 0) return false;
  let isOnlyNodes = true;
  iterateDeletedStructs(transaction, deleteSet, (struct) => {
    if (!(struct instanceof Item)) return;
    const isAttribute = struct.parentSub !== null;
    if (!isAttribute && !isTextNode(struct)) isOnlyNodes = false;
    // An attribute that goes on its own is a change of format.
    if (isAttribute && !(struct.parent as YMap<unknown>)._item?.deleted) {
      isOnlyNodes = false;
    }
  });
  return isOnlyNodes;
};

const markAs = (kind: Mark['kind'], moves: Move[]) =>
  moves.map(({ to, length }): Mark => ({ kind, from: to, length }));

const byAge = (a: ID, b: ID) => a.client - b.client || a.clock - b.clock;

/** Crossings settle within seconds, so older ones no longer matter. */
const MAX_REPLACED = 20;

/**
 * Settles edits that cross a move. Yjs cannot tell a move from a delete plus an insert, so on its own two
 * crossing Enters double the rest of the row, a deleted letter comes back, and a letter typed into the moved
 * text is lost. Only for someone who can write, since the writers settle a crossing for everyone.
 *
 * Every move is recorded in the document as a link from the old letter to the new one. A repair is a move
 * too, so two clients that repair the same crossing end up with the same single copy. A letter typed beside
 * moved text follows it, and so does this person's caret.
 */
export function trackTextMoves(doc: Doc, awareness: Awareness) {
  const log = logOf(doc);
  const index = createMoveIndex(doc);
  placeTypedText(doc);
  const followCaret = createCaretFollower(awareness, index);
  const places = createPlaceLog(doc, index);
  const undo = createUndoFollower(doc, index, places);
  const order = createOrderKeeper(doc, index);
  let unsettled = nothingUnsettled();
  /** Letters another copy replaced. Someone may be dropping that copy for this one at the same moment. */
  let replaced: Stranded[] = [];

  // These are set during a transaction and emptied before it ends.
  /** What the senders of the edit being applied deleted. */
  let sent: Transaction['deleteSet'][] = [];
  let unrecorded: (Move | Mark | UndoNote)[] = [];
  /** The order of the letters before an edit of this person that moved some. */
  let reordering: { before: Stretch[]; moves: Move[] } | null = null;
  /** What this client deleted in the edit being applied. */
  let unsent: Stretch[] = [];

  /**
   * Returns the moves that an edit of this person made. An undo first gets its text back in place, which edits the
   * document and needs an index that already knows this transaction.
   */
  const finishLocalEdit = (transaction: Transaction): (Move | UndoNote)[] => {
    if (transaction.origin instanceof UndoManager) {
      return undo.finishUndo(transaction);
    }
    // The binding is the origin of every edit made in the editor.
    const { editor } = (transaction.origin ?? {}) as Partial<Binding>;
    // A restored version is new text. Linked to the old text, it would take in the edits that crossed it.
    if (editor && takeReplacement(editor)) return [];
    return findMoves(transaction);
  };

  /** Records what an edit of this person deleted on purpose, as part of that edit. */
  const recordCuts = (transaction: Transaction, moves: Move[]) => {
    const isUndo = transaction.origin instanceof UndoManager;
    // Text that only moved would look deleted.
    if (isUndo && undo.wasTooLong()) return;
    const isOthers = ({ client }: ID) => client !== doc.clientID;
    const deleted: Stretch[] = [];
    iterateDeletedStructs(transaction, transaction.deleteSet, (struct) => {
      if (!(struct instanceof Item) || textOf(struct) === null) return;
      const { id, length } = struct;
      if (id.clock >= (transaction.beforeState.get(id.client) ?? 0)) return;
      deleted.push({ from: id, length });
    });
    const stayed = without(deleteSetOf(deleted), deleteSetOf(moves));
    const cuts = joinStretches(
      index
        .runsOf(stretchesOf(stayed), isOthers)
        // Redo has already put this person's cut back. Undo can take a second copy away, which is not the letter.
        .filter(({ isCut, live }) => !isCut && !(isUndo && live.length > 0))
    );
    if (cuts.length === 0) return;
    const first = createID(doc.clientID, getState(doc.store, doc.clientID));
    addToClosed(doc, transaction, () => cutsOf(doc).push(cuts.map(encodeCut)));
    index.addCuts(cuts.map((cut, i) => ({ ...cut, entry: idAt(first, i) })));
  };

  const onLocalEdit = (transaction: Transaction) => {
    const { moved } = index.learn(transaction);
    unsettled.moved = unsettled.moved.concat(moved);
    index.erase([transaction.deleteSet]);
    const entries = finishLocalEdit(transaction);
    unrecorded = unrecorded.concat(entries);
    const moves = entries.filter(
      (entry) => 'to' in entry && entry.kind !== 'row'
    );
    recordCuts(transaction, moves);
    if (moves.length > 0)
      reordering = { before: order.read(transaction), moves };
  };

  /**
   * This person's letters that this edit deleted for a copy that is gone too. Repairs that cross can each take the
   * other's copy for the one that stays, and then no copy is left.
   */
  const findCircled = ({ deleteSet }: Transaction) => {
    const circled: ID[] = [];
    for (const { clock, len } of deleteSet.clients.get(doc.clientID) ?? []) {
      const first = createID(doc.clientID, clock);
      for (let i = 0; i < len; ) {
        const { settled, length } = index.settleRun(idAt(first, i));
        const isCircle =
          settled.isLost &&
          settled.trail.every((id) => index.linksFrom(id).length > 0);
        const end = Math.min(len, i + length);
        for (let k = i; isCircle && k < end; k++) {
          const id = idAt(first, k);
          const item = getItem(doc.store, id);
          if (item instanceof Item && textOf(item) !== null) circled.push(id);
        }
        i = end;
      }
    }
    return keepLetters(circled, doc);
  };

  const onRemoteEdit = (transaction: Transaction) => {
    order.watch(transaction);
    const { moved, deleted, erased, placed, ordered, early, withheld } =
      index.learn(transaction);
    undo.learn(readNewNotes(transaction));
    order.forget(early);
    // A row that a repair moved is where it belongs. Letters it put back in order are what the check compares.
    order.accept(placed, transaction.origin === REPAIR ? [] : ordered);
    // Not `push(...)`, which fails on the letters of a long text.
    unsettled.moved = unsettled.moved.concat(moved);
    unsettled.deleted = unsettled.deleted.concat(deleted);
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
      stranded.push(...findCircled(transaction));
      if (transaction.origin !== REPAIR) {
        unsettled.overtaken.push(
          ...findOvertaken(transaction, index.isCopy, index.originsOf)
        );
        unsettled.overtaking.push(
          ...findOvertaking(transaction, index.originsOf)
        );
        order.doubt(findUnplaced(transaction, index, order.isDoubted));
      }
      if (followCaret(stranded, transaction)) {
        unsettled.caretMoved = true;
      }
    }
    // A repair has no sender. What it deletes, it deletes on purpose.
    index.erase(transaction.local ? [transaction.deleteSet] : sent);
    sent = [];
    if (transaction.beforeState.size > 0) {
      unsettled.released = unsettled.released.concat(
        withheld,
        readOldCuts(transaction)
      );
    }
    if (changedLog(transaction)) {
      const isLost = ({ ids }: Stranded) =>
        toStretches(ids).some(({ from, length }) => {
          for (let i = 0; i < length; ) {
            const run = index.settleRun(idAt(from, i));
            if (run.settled.isLost) return true;
            i += run.length;
          }
          return false;
        });
      unsettled.stranded.push(...replaced.filter(isLost));
      replaced = replaced.filter((letters) => !isLost(letters));
    }
  };

  doc.on('beforeTransaction', (transaction: Transaction) => {
    if (transaction.origin instanceof UndoManager) {
      undo.prepare(transaction.origin, transaction);
    }
  });

  // Runs before the binding applies the edit and before Yjs discards the text of deleted rows.
  doc.on('beforeObserverCalls', (transaction: Transaction) => {
    // A repair strands text and moves the caret as someone else's edit does.
    if (transaction.local && transaction.origin !== REPAIR) {
      places.record(transaction);
      onLocalEdit(transaction);
    } else {
      onRemoteEdit(transaction);
    }
    // Someone else's edit is recorded here because `record` asks the index which letters moved on, and `onRemoteEdit`
    // is where the index learns that. For a local edit, this second call records what undo tidied up.
    places.record(transaction);
  });

  // A peer that saw only the deletion would drop its own copy, so the record has to travel with the move. The
  // outbox sends updates from one tick in one batch.
  doc.on('afterTransaction', (transaction: Transaction) => {
    // The undo manager listens after this one. It would take the join for an edit and empty the redo stack.
    if (transaction.local && isJoin(transaction)) {
      changeOrigin(transaction, JOIN);
    }
    if (unsent.length > 0) {
      // The outbox skips a remote transaction, so what this client deleted in one goes out as an update of its own.
      const update = encodeDeletions(deleteSetOf(unsent));
      unsent = [];
      doc.emit('update', [update, REPAIR, doc, transaction]);
    }
    if (unrecorded.length === 0) return;
    const entries = unrecorded;
    unrecorded = [];
    // Everyone else has to know that this new order is meant.
    if (reordering) {
      const { before: earlier, moves } = reordering;
      const placed = order.findReordered(earlier, moves);
      order.accept(placed, []);
      for (const at of placed) entries.push({ kind: 'placed', ...at });
      reordering = null;
    }
    doc.transact(() => log.push(entries.map(encodeEntry)), RECORD);
  });

  const remember = (letters: Stranded[]) => {
    replaced = [...replaced, ...letters].slice(-MAX_REPLACED);
  };

  /**
   * The first place in its row that a letter was at. Undo puts text back beside its deleted copy, so right before a
   * later place there can be the last letter of another copy of the same text.
   */
  const firstPlace = (letter: ID, trail: ID[]) => {
    const start = getItem(doc.store, letter);
    // Any other letter has the one before it in the same item.
    if (!(start instanceof Item) || start.id.clock !== letter.clock) {
      return letter;
    }
    const row = rowOf(doc, letter);
    const places = new Map(
      [...trail, ...index.originsOf(letter)]
        .filter((id) => rowOf(doc, id) === row)
        .map((id) => [getItem(doc.store, id), id])
    );
    places.delete(start);
    let first = letter;
    for (let item = start.left; item && places.size > 0; item = item.left) {
      first = places.get(item) ?? first;
      places.delete(item);
    }
    return first;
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
        const before = index.findBefore(firstPlace(trail[0]!, trail));
        if (!before?.keep || rowOf(doc, before.keep) !== kept) continue;
        // A row starts at its break, so the letter before the break never was in it.
        const isThere = (one: ID) => rowOf(doc, one) === row;
        if (before.trail.some(isThere)) continue;
        if (index.originsOf(before.keep).some(isThere)) continue;
        if (!isAfterText(doc, id) || !isFromBreak(doc, id)) continue;
        // An order that someone put back can have it behind the break, and then no break brings it in front.
        if (offsetOf(doc, before.keep) > offsetOf(doc, keep)) continue;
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
    const [erased, crossed] = index.whileUnchanged(() => [
      deleted.map(index.settle),
      moved.map(index.settle),
    ]);
    const gone = [
      ...erased,
      ...crossed.filter(({ wasErased }) => wasErased),
    ].flatMap(({ keep, extra }) => (keep ? [keep, ...extra] : extra));
    const erasures = toStretches(gone.sort(byAge));
    const withheld = index
      .runsOf(erasures)
      .filter(({ from, isCut }) => isCut && isLive(doc, from))
      .map(({ from, length }): Mark => ({ kind: 'withheld', from, length }));
    for (const letters of erasures) removeLetters(letters, transaction);
    // A copy that already went down with its row counts too. Its author may be putting it back right now.
    index.erase([deleteSetOf(erasures)]);
    const links = new Map<string, [ID, ID]>();
    const dropped: ID[] = [];
    const extras: ID[] = [];
    const seen = new Set<string>();
    const doubled = new Set<XmlText>();
    for (const { keep, extra } of crossed) {
      for (const id of extra) {
        const key = `${id.client}:${id.clock}`;
        const wasLive = isLive(doc, id) && !seen.has(key);
        const isOwn = id.client === doc.clientID;
        seen.add(key);
        extras.push(id);
        if (keep && wasLive && isOwn) dropped.push(id);
        if (isOwn && index.isRecreated(id)) doubled.add(rowOf(doc, id)!);
        // Only its author can tell that a copy went down with its row.
        if (keep && (wasLive || isOwn)) {
          links.set(key, [id, keep]);
        }
      }
    }
    for (const letters of toStretches(extras.sort(byAge))) {
      removeLetters(letters, transaction);
    }
    remember(keepLetters(dropped, doc));
    // Someone else brought the same row back.
    for (const row of doubled) removeIfEmpty(row);
    const lost = index.whileUnchanged(() => findLostSplits(crossed));
    const split = lost.flatMap(({ keep, gone }) =>
      undo.remake(rowOf(doc, gone)!._item!.id, transaction, () =>
        splitRow(keep, gone, transaction)
      )
    );
    return { moves: toMoves([...links.values(), ...split]), marks: withheld };
  };

  const settleStranded = ({ stranded }: Unsettled, transaction: Transaction) =>
    // Back to front, so two stretches typed after the same letter keep their order.
    stranded.reverse().flatMap((letters) => {
      const isPlaced = index.whileUnchanged(() =>
        letters.ids.map(
          (id) => index.linksFrom(id).length > 0 && !index.settle(id).isLost
        )
      );
      if (isPlaced.includes(true)) remember([letters]);
      const rest: Stranded[] = [];
      letters.ids.forEach((id, i) => {
        if (isPlaced[i]) return;
        if (i > 0 && !isPlaced[i - 1]) {
          const last = rest.at(-1)!;
          last.ids.push(id);
          last.text += letters.text[i];
          return;
        }
        rest.push({
          ...letters,
          ids: [id],
          text: letters.text[i]!,
          // The letter before it in this text is already where it belongs.
          left: i > 0 ? letters.ids[i - 1]! : letters.left,
        });
      });
      return rest
        .reverse()
        .flatMap((one) => placeStranded(one, transaction, index));
    });

  const settleOvertaken = (
    { overtaken, overtaking }: Unsettled,
    transaction: Transaction
  ) => {
    const inFront = overtaken
      .filter(({ row, front }) => !row.deleted && !front.deleted)
      .flatMap((one) =>
        undo.remake(one.row.id, transaction, () => moveInFront(one, doc))
      );
    const behind = overtaking.flatMap(({ rows, last }) =>
      // Each one goes right behind the split, so the last one goes first.
      [...rows]
        .reverse()
        .filter(({ deleted }) => !deleted)
        .flatMap((row) =>
          undo.remake(row.id, transaction, () => moveBehind(row, last, doc))
        )
    );
    return toMoves([...inFront, ...behind]);
  };

  /** Settles what the last remote edit crossed. */
  const repair = () => {
    const current = unsettled;
    unsettled = nothingUnsettled();
    if (current.caretMoved && awareness.getLocalState()) {
      awareness.setLocalState(awareness.getLocalState());
    }
    doc.transact((transaction) => {
      let moves: (Move | UndoNote)[];
      let marks: Mark[] = [];
      if (current.moved.length + current.deleted.length > 0) {
        // Stranded text waits for the repair after this one, when the extra copies are gone.
        unsettled.released = current.released;
        unsettled.stranded = current.stranded;
        unsettled.overtaken = current.overtaken;
        unsettled.overtaking = current.overtaking;
        ({ moves, marks } = settleCopies(current, transaction));
      } else if (current.released.length > 0) {
        unsettled.stranded = current.stranded;
        unsettled.overtaken = current.overtaken;
        unsettled.overtaking = current.overtaking;
        moves = undo.release(current.released, transaction);
      } else if (current.misplaced) {
        const ordered = order.putBack(current.misplaced, transaction);
        moves = ordered;
        marks = markAs('ordered', ordered);
      } else {
        moves = settleStranded(current, transaction);
        const rows = settleOvertaken(current, transaction);
        moves.push(...rows);
        // Others saw these rows the wrong way round, and would put the letters back in that order.
        marks = markAs('placed', rows);
      }
      if (moves.length + marks.length > 0) {
        log.push([...moves, ...marks].map(encodeEntry));
      }
      tidyRows(transaction);
    }, REPAIR);
  };

  return {
    /**
     * Call it with remote updates, in the transaction that just applied them. `removed` is what this client took out
     * to keep the rows as the binding needs them.
     */
    receive(updates: Uint8Array[], removed: Untidy) {
      sent = updates.map((update) => decodeUpdate(update).ds);
      unsent = [...removed.letters, ...removed.nodes];
      for (const letters of removed.letters) {
        unrecorded.push({ kind: 'homeless', ...letters });
      }
    },
    /**
     * The repair that the last remote edit needs, or null. Ask once the editor has committed that edit, and run the
     * repair before the next one. Asking also closes the order this client was watching.
     */
    nextRepair() {
      const { moved, deleted, stranded, overtaken, overtaking, caretMoved } =
        unsettled;
      if (moved.length + deleted.length > 0) return repair;
      unsettled.released = undo.findReleased(unsettled.released);
      if (unsettled.released.length > 0) return repair;
      if (stranded.length + overtaken.length + overtaking.length > 0) {
        return repair;
      }
      unsettled.misplaced = index.whileUnchanged(order.findMisplaced);
      return unsettled.misplaced !== null || caretMoved ? repair : null;
    },
  };
}
