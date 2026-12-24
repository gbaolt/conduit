import {
  decodeUpdate,
  type Doc,
  getItem,
  getState,
  type ID,
  isDeleted,
  Item,
  iterateDeletedStructs,
  type Transaction,
  XmlText,
} from 'yjs';

import {
  idAt,
  isTextNode,
  type Stretch,
  textOf,
  type Untidy,
} from './canvas-text-rows';

const idsOf = ({ from, length }: Stretch) =>
  Array.from({ length }, (_, i) => idAt(from, i));

/**
 * What a viewer's doc changed by itself, to keep the editor in step with it. A writer sends such a change. A
 * viewer cannot, so everyone else may still show text that this doc deleted.
 */
export function trackOwnChanges(doc: Doc) {
  let letters: ID[] = [];
  let nodes: ID[] = [];

  // Yjs discards what a deleted item was right after this event.
  doc.on('afterTransaction', (transaction: Transaction) => {
    if (!transaction.local) return;
    iterateDeletedStructs(transaction, transaction.deleteSet, (struct) => {
      if (!(struct instanceof Item)) return;
      if (isTextNode(struct)) nodes.push(struct.id);
      else if (textOf(struct) !== null) {
        letters = letters.concat(
          idsOf({ from: struct.id, length: struct.length })
        );
      }
    });
  });

  /** Whether everyone else has a text node before this letter, and so shows it. */
  const isShownElsewhere = (letter: ID) => {
    const start = getItem(doc.store, letter);
    if (!(start instanceof Item) || !(start.parent instanceof XmlText)) {
      return false;
    }
    if (start.parent._item?.deleted) return false;
    for (let item: Item | null = start; item; item = item.left) {
      const { client, clock } = item.id;
      // Yjs merges deleted neighbors, so one item can hold the node and the letter.
      const end = item === start ? letter.clock : clock + item.length;
      const holdsNode = nodes.some(
        (node) =>
          node.client === client && node.clock >= clock && node.clock < end
      );
      if (holdsNode) return true;
      if (!item.deleted && textOf(item) === null) return isTextNode(item);
    }
    return false;
  };

  return {
    /** Forgets what these updates delete for everyone, and adds what this doc `removed` when it applied them. */
    receive(updates: Uint8Array[], removed: Untidy) {
      if (letters.length + nodes.length > 0) {
        const sets = updates.map((update) => decodeUpdate(update).ds);
        const isOwn = (id: ID) => !sets.some((set) => isDeleted(set, id));
        letters = letters.filter(isOwn);
        nodes = nodes.filter(isOwn);
      }
      letters = letters.concat(removed.letters.flatMap(idsOf));
      nodes = nodes.concat(removed.nodes.flatMap(idsOf));
    },
    /** Whether the viewer shows something else than everyone who can write. */
    haveDiverged() {
      // The editor adds a blank row to an empty canvas. It is one too many once someone's row arrives.
      const hasOwnRow = getState(doc.store, doc.clientID) > 0;
      if (hasOwnRow && doc.get('root', XmlText).length > 1) return true;
      return letters.some(isShownElsewhere);
    },
  };
}
