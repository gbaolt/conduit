import {
  ContentAny,
  createID,
  type Doc,
  findIndexSS,
  GC,
  getState,
  type ID,
  Item,
  type Transaction,
} from 'yjs';

import { insertedBy, type Stretch, wasText } from './canvas-text-rows';

const MOVES = ['move', 'restored', 'returned'] as const;

/** Letters that left `from` and were typed again at `to`, in one edit. */
export type Move = Stretch & {
  /**
   * `restored` when undo brought back letters that were deleted. Any earlier deletion of them no longer counts.
   * `returned` is the same for a copy that had moved on before, so nobody takes it for the one that came back last.
   */
  kind: (typeof MOVES)[number];
  to: ID;
};

const MARKS = ['homeless', 'erased', 'placed', 'ordered', 'withheld'] as const;

export type Mark = Stretch & {
  /**
   * `homeless` for letters a client took out because they had no text node, not because someone erased them.
   * `erased` for letters someone did erase, while someone else moved them or took them out.
   * `placed` for letters that someone put in another order than before on purpose, so nobody puts them back.
   * `ordered` for letters that a repair put back in order, so the letters around them stay where they are.
   * `withheld` for letters that a repair took out because a cut of them stood. They come back if it did not any more.
   */
  kind: (typeof MARKS)[number];
};

/** A deleted row that undo or redo brought back as a new one. Yjs tells that to nobody but the person who did it. */
export type RowReturn = { kind: 'row'; from: ID; to: ID };

const MAKINGS = ['unmade', 'remade'] as const;

/**
 * `unmade` for typed letters and new rows whose author undid them after someone else had deleted them. The undo of that
 * deletion must not bring them back. `remade` when the author redid them.
 */
export type Making = Stretch & { kind: (typeof MAKINGS)[number] };

/** What undo and redo tell the undo of other people. It changes nothing in the document. */
export type UndoNote = RowReturn | Making;

/**
 * How the document stores an entry of the log, for good. The first part names the kind, and a client ignores a
 * kind it does not know. So never change what a kind holds. Give a changed layout a new name.
 */
type StoredEntry =
  | [
      kind: Move['kind'],
      fromClient: number,
      fromClock: number,
      toClient: number,
      toClock: number,
      length: number,
    ]
  | [
      kind: Mark['kind'] | Making['kind'],
      client: number,
      clock: number,
      length: number,
    ]
  | [
      kind: RowReturn['kind'],
      fromClient: number,
      fromClock: number,
      toClient: number,
      toClock: number,
    ];

/**
 * The origins of the transactions this code makes by itself. The binding skips an edit with the binding as its
 * origin, and undo tracks such an edit and one with no origin. So each of these has another one.
 */
export const REPAIR = Symbol('canvas repair');
export const RECORD = Symbol('canvas record');

export const logOf = (doc: Doc) => doc.getArray<StoredEntry>('moves');

/** Whether this transaction added to the log. */
export const changedLog = ({ changed, doc }: Transaction) =>
  changed.has(logOf(doc) as never);

export function encodeEntry(entry: Move | Mark | UndoNote): StoredEntry {
  if (entry.kind === 'row') {
    const { kind, from, to } = entry;
    return [kind, from.client, from.clock, to.client, to.clock];
  }
  const { from, length } = entry;
  if (!('to' in entry)) return [entry.kind, from.client, from.clock, length];
  const { to } = entry;
  return [entry.kind, from.client, from.clock, to.client, to.clock, length];
}

function decodeEntry(value: unknown): Move | Mark | UndoNote | null {
  if (!Array.isArray(value)) return null;
  const [kind, ...ids] = value;
  if (!ids.every((part) => Number.isSafeInteger(part) && part >= 0))
    return null;
  if (kind === 'row' && ids.length === 4) {
    const [fromClient, fromClock, toClient, toClock] = ids;
    const from = createID(fromClient, fromClock);
    return { kind, from, to: createID(toClient, toClock) };
  }
  const move = MOVES.find((one) => one === kind);
  if (move && ids.length === 5) {
    const [fromClient, fromClock, toClient, toClock, length] = ids;
    const from = createID(fromClient, fromClock);
    const to = createID(toClient, toClock);
    return { kind: move, from, to, length };
  }
  const mark = [...MARKS, ...MAKINGS].find((one) => one === kind);
  if (mark && ids.length === 3) {
    const [client, clock, length] = ids;
    return { kind: mark, from: createID(client, clock), length };
  }
  return null;
}

/** Whether an item holds entries of the log and nothing else. */
export const holdsEntries = ({ content }: Item) =>
  content instanceof ContentAny &&
  content.arr.every((value) => decodeEntry(value) !== null);

/** The stretches that these letters are, in the order given. */
export function toStretches(letters: ID[]) {
  const stretches: Stretch[] = [];
  for (const { client, clock } of letters) {
    const last = stretches.at(-1);
    if (
      last?.from.client === client &&
      last.from.clock + last.length === clock
    ) {
      last.length++;
    } else stretches.push({ from: createID(client, clock), length: 1 });
  }
  return stretches;
}

/** One entry per stretch of letters that moved together. */
export function toMoves(
  links: [from: ID, to: ID][],
  kind: Move['kind'] = 'move'
) {
  const moves: Move[] = [];
  for (const [from, to] of links) {
    const last = moves.at(-1);
    if (
      last &&
      last.from.client === from.client &&
      last.from.clock + last.length === from.clock &&
      last.to.client === to.client &&
      last.to.clock + last.length === to.clock
    ) {
      last.length++;
    } else {
      moves.push({ kind, from, to, length: 1 });
    }
  }
  return moves;
}

/**
 * Tells whether a stretch of ids names letters this document holds. Text that was deleted counts, though Yjs may
 * have discarded what it said. It reads each client's items once, however many stretches ask about them.
 */
export function createLetterCheck({ store }: Doc) {
  /** For each item of a client, how many before it hold something other than letters. */
  const othersBefore = new Map<number, number[]>();
  const countOthers = (client: number) => {
    let count = 0;
    const counts = [0];
    for (const struct of store.clients.get(client)!) {
      const isLetters =
        struct instanceof GC || (struct instanceof Item && wasText(struct));
      if (!isLetters) count++;
      counts.push(count);
    }
    othersBefore.set(client, counts);
    return counts;
  };
  return ({ client, clock }: ID, length: number) => {
    const end = clock + length;
    if (length === 0 || end > getState(store, client)) return false;
    const counts = othersBefore.get(client) ?? countOthers(client);
    const structs = store.clients.get(client)!;
    const first = findIndexSS(structs, clock);
    const last = findIndexSS(structs, end - 1);
    return counts[first] === counts[last + 1];
  };
}

const isNote = (entry: Move | Mark | UndoNote): entry is UndoNote =>
  entry.kind === 'row' || MAKINGS.some((kind) => kind === entry.kind);

function* newEntries(transaction: Transaction) {
  if (!changedLog(transaction)) return;
  const { afterState, beforeState, doc } = transaction;
  const log = logOf(doc);
  for (const [client, clock] of afterState) {
    if (clock === (beforeState.get(client) ?? 0)) continue;
    for (const { parent, content } of insertedBy(client, transaction)) {
      if (parent !== log) continue;
      for (const value of content.getContent()) {
        const entry = decodeEntry(value);
        if (entry) yield entry;
      }
    }
  }
}

/**
 * The entries about letters that this transaction added. They come from other people's clients, so one that names
 * anything but letters of this document is left out.
 */
export function readNewEntries(transaction: Transaction) {
  const entries: (Move | Mark)[] = [];
  const areLetters = createLetterCheck(transaction.doc);
  for (const entry of newEntries(transaction)) {
    if (isNote(entry)) continue;
    if (!areLetters(entry.from, entry.length)) continue;
    if ('to' in entry && !areLetters(entry.to, entry.length)) continue;
    entries.push(entry);
  }
  return entries;
}

/** The notes that this transaction added. One that names what this document does not hold is left out. */
export function readNewNotes(transaction: Transaction) {
  const { store } = transaction.doc;
  const isHere = ({ client, clock }: ID, length = 1) =>
    length > 0 && clock + length <= getState(store, client);
  return [...newEntries(transaction)]
    .filter(isNote)
    .filter((note) =>
      note.kind === 'row'
        ? isHere(note.from) && isHere(note.to)
        : isHere(note.from, note.length)
    );
}
