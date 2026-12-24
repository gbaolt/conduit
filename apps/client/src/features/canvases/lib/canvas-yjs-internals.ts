import {
  type Doc,
  getState,
  type ID,
  type Item,
  type Transaction,
  type XmlText,
  type YTextEvent,
} from 'yjs';

/*
 * Everything here relies on how Yjs works inside, which its types do not promise. Each function has a test that fails
 * when an upgrade changes that.
 */

/**
 * Makes what `insert` adds part of a transaction that Yjs has already closed. In one of its own, the editor would
 * read the new text with its row and once more by itself.
 */
export function addToClosed<T>(
  doc: Doc,
  transaction: Transaction,
  insert: () => T
) {
  const open = doc._transaction;
  doc._transaction = transaction;
  try {
    return insert();
  } finally {
    doc._transaction = open;
    const clock = getState(doc.store, doc.clientID);
    if (clock > 0) transaction.afterState.set(doc.clientID, clock);
  }
}

/** Tells undo and redo that this item came back as the one at `to`. */
export function markRedone(item: Item, to: ID) {
  item.redone = to;
}

/** Stops Yjs from discarding the text of a deleted item and of the rows it is in. */
export function keepContent(from: Item | null) {
  let item = from;
  while (item && !item.keep) {
    item.keep = true;
    item = (item.parent as XmlText)._item;
  }
}

/**
 * Yjs remembers positions in a row to find the next one faster, and only its own edits keep them right. It has no
 * public way to forget them.
 */
export function forgetPositions({ _searchMarker: positions }: XmlText) {
  if (positions) positions.length = 0;
}

/**
 * Gives a finished transaction another origin. An undo manager that listens after the caller goes by the new one, so
 * an origin that it does not track hides the edit from it.
 */
export function changeOrigin(transaction: Transaction, origin: unknown) {
  transaction.origin = origin;
}

/**
 * Puts what an edit inserted at one place ahead of what it deleted there. When a new text node replaces an old one
 * that holds a letter the edit does not know of, the binding gives that letter to the text node in front, as soon
 * as it reads the deletion. Without a node in front it deletes the first letters of the row instead.
 *
 * Yjs makes the delta once per event, so everyone who reads it later gets the changed order.
 */
export function putInsertsFirst({ delta }: YTextEvent) {
  delta.forEach((edit, i) => {
    if (edit.insert === undefined) return;
    let at = i;
    while (delta[at - 1]?.delete !== undefined) at--;
    delta.splice(i, 1);
    delta.splice(at, 0, edit);
  });
}
