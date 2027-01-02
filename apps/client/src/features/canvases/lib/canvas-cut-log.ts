import {
  ContentAny,
  createID,
  type Doc,
  type ID,
  Item,
  iterateDeletedStructs,
  type Transaction,
} from 'yjs';

import { createLetterCheck } from './canvas-move-log';
import { idAt, insertedBy, type Stretch } from './canvas-text-rows';

/**
 * How the document stores one cut, for good. Only its author takes it out again, with an undo, so the client id of the
 * entry tells who cut the letters. A client that does not know this list ignores it.
 */
type StoredCut = [client: number, clock: number, length: number];

/** Letters that someone deleted on purpose. `entry` is there for as long as the cut stands. */
export type Cut = Stretch & { entry: ID };

/**
 * Who deleted which letters. Yjs marks a letter as deleted without a name, so one person's undo cannot see that someone
 * else deleted it too.
 *
 * An entry is part of the edit that deletes the letters. Undo and redo of that edit then take the entry out and put it
 * back by themselves.
 */
export const cutsOf = (doc: Doc) => doc.getArray<StoredCut>('cuts');

export const encodeCut = ({ from, length }: Stretch): StoredCut => [
  from.client,
  from.clock,
  length,
];

/** The letters that an item of the list names, one stretch for each entry. */
export function readCuts(content: unknown) {
  if (!(content instanceof ContentAny)) return [];
  return content.arr.map((value: unknown): Stretch | null => {
    if (!Array.isArray(value) || value.length !== 3) return null;
    if (!value.every((part) => Number.isSafeInteger(part) && part >= 0))
      return null;
    const [client, clock, length] = value;
    return { from: createID(client, clock), length };
  });
}

/** Whether this transaction added a cut or took one back. */
export const changedCuts = ({ changed, doc }: Transaction) =>
  changed.has(cutsOf(doc) as never);

/** The cuts this transaction added. They come from other people's clients, as the entries of the move log do. */
export function readNewCuts(transaction: Transaction) {
  const found: Cut[] = [];
  if (!changedCuts(transaction)) return found;
  const { afterState, beforeState, doc } = transaction;
  const log = cutsOf(doc);
  const areLetters = createLetterCheck(doc);
  for (const [client, clock] of afterState) {
    if (clock === (beforeState.get(client) ?? 0)) continue;
    for (const { id, parent, content } of insertedBy(client, transaction)) {
      if (parent !== log) continue;
      readCuts(content).forEach((cut, i) => {
        if (!cut || !areLetters(cut.from, cut.length)) return;
        found.push({ ...cut, entry: idAt(id, i) });
      });
    }
  }
  return found;
}

/** The letters whose cuts are among these items of a document. */
export function readCutsIn(
  ids: Transaction['deleteSet'],
  transaction: Transaction
) {
  const letters: Stretch[] = [];
  const log = cutsOf(transaction.doc);
  iterateDeletedStructs(transaction, ids, (struct) => {
    if (!(struct instanceof Item) || struct.parent !== log) return;
    for (const cut of readCuts(struct.content)) if (cut) letters.push(cut);
  });
  return letters;
}

/** The letters whose cuts this transaction took back. */
export const readOldCuts = (transaction: Transaction) =>
  changedCuts(transaction)
    ? readCutsIn(transaction.deleteSet, transaction)
    : [];
