import {
  type Doc,
  type ID,
  isDeleted,
  Item,
  iterateDeletedStructs,
  type Transaction,
  XmlText,
} from 'yjs';

import type { MoveIndex } from './canvas-move-index';
import { covers, createStretchIndex } from './canvas-stretch-index';
import {
  attributesOf,
  idAt,
  isTextNode,
  rowIn,
  textItems,
  textOf,
} from './canvas-text-rows';
import { keepAttributes, keepContent } from './canvas-yjs-internals';

export type RowMark = { letter: ID; up: number };

/** What was beside an item when it was deleted. */
export type Place = {
  left: ID | null;
  /** The nearest item in front that went in the same edit, when that is not `left`. */
  before: ID | null;
  /** The next letter for a letter, and the next item for anything else. */
  right: ID | null;
  /** The text node that held it, and the format that it had then. */
  node: { id: ID; attributes: [string, unknown][] } | null;
  /** Whether it was a letter with nothing but its text node in front of it. */
  startsRow: boolean;
  /** Whether it was between two letters of that node, so it had no format of its own. */
  isInside: boolean;
  /**
   * The last letter of `left` when that is a row, and how many rows up from the letter it is. Someone else's row that
   * comes back is a new one, and Yjs tells that to nobody but its author. The letters can be followed.
   */
  leftEnd: RowMark | null;
  /** The same for the first letter of `right`. */
  rightStart: RowMark | null;
  /** Whether it arrived already deleted, so this client never showed it here. */
  cameDeleted: boolean;
  /** Counts the edits, so a later one has a higher number. */
  time: number;
};

function markRow(
  row: Item | null,
  end: 'first' | 'last',
  wasThere: (item: Item) => boolean
): RowMark | null {
  const type = row && rowIn(row);
  if (!type) return null;
  const letters = [...textItems(type)].filter(wasThere);
  const item = letters.at(end === 'first' ? 0 : -1);
  if (!item) return null;
  let up = 0;
  for (let at = item.parent as XmlText; at !== type; up++) {
    at = at._item!.parent as XmlText;
  }
  return { letter: end === 'first' ? item.id : item.lastId, up };
}

function walkTo(
  start: Item | null,
  step: 'left' | 'right',
  keep: (one: Item) => boolean,
  memo?: Map<Item, Item | null>
) {
  const skipped: Item[] = [];
  let at = start;
  while (at) {
    const cached = memo?.get(at);
    if (cached !== undefined) {
      at = cached;
      break;
    }
    if (keep(at)) break;
    skipped.push(at);
    at = at[step];
  }
  if (memo) {
    for (const one of skipped) memo.set(one, at);
  }
  return at;
}

/**
 * Remembers what was beside each item when it was deleted, so undo can put it back there. The deleted items around it
 * do not tell. They include letters that had left the row before the item came, and letters that went elsewhere since.
 */
export function createPlaceLog(doc: Doc, index: MoveIndex) {
  const places = createStretchIndex<Place>({ steps: 0 });
  let time = 0;

  const stretchOf = (id: ID) =>
    places.near(id).find((stretch) => covers(stretch, id));

  return {
    /** Call before Yjs discards what the transaction deleted, and after the index has learned any remote moves in it. */
    record(transaction: Transaction) {
      const { beforeState, deleteSet } = transaction;
      time++;
      // What a document held when it was opened did not arrive.
      const canArrive = !transaction.local && beforeState.size > 0;
      const isNew = ({ id }: Item) =>
        id.clock >= (beforeState.get(id.client) ?? 0);
      const stayedOnArrival = new Map<Item, boolean>();
      const didStayOnArrival = (one: Item) => {
        let stayed = stayedOnArrival.get(one);
        if (stayed === undefined) {
          stayed = index.linksFrom(one.id).length === 0;
          stayedOnArrival.set(one, stayed);
        }
        return stayed;
      };
      const wasThereOnArrival = (one: Item) =>
        !one.deleted || (isNew(one) && didStayOnArrival(one));
      const wasHere = (one: Item) =>
        !isNew(one) && (!one.deleted || isDeleted(deleteSet, one.id));
      const arrivedLeft = new Map<Item, Item | null>();
      const arrivedRight = new Map<Item, Item | null>();
      iterateDeletedStructs(transaction, deleteSet, (item) => {
        if (!(item instanceof Item) || item.parentSub !== null) return;
        const row = rowIn(item);
        // An undo step that holds text of this row can need the whole row again.
        if (row && item.keep) keepAttributes(row);
        // Undo of this client takes its own row back, also where someone else brings it back.
        if (row && item.id.client === doc.clientID) keepContent(item);
        if (!(item.parent instanceof XmlText) || stretchOf(item.id)) return;
        // Someone else's copy can arrive already deleted. What arrived together with it was beside it, but not the
        // letters that moved on from there, which can be the ones that it is a copy of.
        const cameDeleted = isNew(item);
        if (cameDeleted && !canArrive) return;
        const wasThere = cameDeleted ? wasThereOnArrival : wasHere;
        const left = walkTo(
          item.left,
          'left',
          wasThere,
          cameDeleted ? arrivedLeft : undefined
        );
        let before = left;
        while (
          before &&
          (!wasThere(before) || !isDeleted(deleteSet, before.id))
        ) {
          before = before.left;
        }
        const isLetter = textOf(item) !== null;
        const next = walkTo(
          item.right,
          'right',
          wasThere,
          cameDeleted ? arrivedRight : undefined
        );
        let right = next;
        while (
          right &&
          (!wasThere(right) || (isLetter && textOf(right) === null))
        ) {
          right = right.right;
        }
        let node = left;
        while (node && (!wasThere(node) || textOf(node) !== null)) {
          node = node.left;
        }
        let first = left;
        while (first && (!wasThere(first) || isTextNode(first))) {
          first = first.left;
        }
        places.add(item.id, item.length, {
          startsRow: isLetter && first === null,
          left: left && left.lastId,
          before: before && before !== left ? before.lastId : null,
          right: right && right.id,
          node:
            node && isTextNode(node)
              ? { id: node.id, attributes: attributesOf(node) }
              : null,
          isInside:
            left !== null &&
            next !== null &&
            textOf(left) !== null &&
            textOf(next) !== null,
          leftEnd: markRow(left, 'last', wasThere),
          rightStart: markRow(right, 'first', wasThere),
          cameDeleted,
          time,
        });
      });
    },

    /** Whether the letter was the first of those that went from one place together. */
    isFirst: (id: ID) => stretchOf(id)?.start === id.clock,

    /** Whether this letter was the first of its row when it went, with one of the others behind it there. */
    startsRowOf(first: ID, others: ID[]) {
      let stretch = stretchOf(first);
      if (stretch?.start !== first.clock || !stretch.value.startsRow) {
        return false;
      }
      const seen = new Set<Place>();
      while (stretch && !seen.has(stretch.value)) {
        const value: Place = stretch.value;
        if (others.some((id) => stretchOf(id)?.value === value)) return true;
        seen.add(value);
        stretch = value.right ? stretchOf(value.right) : undefined;
      }
      return false;
    },

    /** Where a deleted item was, or null when nobody saw it go. */
    find(id: ID): Place | null {
      const stretch = stretchOf(id);
      if (!stretch) return null;
      if (stretch.start === id.clock) return stretch.value;
      // The letter before it went with it.
      return {
        ...stretch.value,
        left: idAt(id, -1),
        before: null,
        leftEnd: null,
      };
    },
  };
}

export type PlaceLog = ReturnType<typeof createPlaceLog>;
