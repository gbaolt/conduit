import {
  type ID,
  isDeleted,
  Item,
  iterateDeletedStructs,
  type Transaction,
  XmlText,
} from 'yjs';

import { covers, createStretchIndex } from './canvas-stretch-index';
import {
  attributesOf,
  idAt,
  isTextNode,
  PLAIN_ROW,
  rowIn,
  textItems,
  textOf,
} from './canvas-text-rows';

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
  /** Whether it was between two letters of that node, so it had no format of its own. */
  isInside: boolean;
  /**
   * The last letter of `left` when that is a row, and how many rows up from the letter it is. Someone else's row that
   * comes back is a new one, and Yjs tells that to nobody but its author. The letters can be followed.
   */
  leftEnd: RowMark | null;
  /** The same for the first letter of `right`. */
  rightStart: RowMark | null;
  /** The attributes of a deleted row, so redo can recreate it even after Yjs discards them. */
  rowAttributes: [string, unknown][] | null;
  /** Counts the edits, so a later one has a higher number. */
  time: number;
};

function rowAttributesOf(item: Item): [string, unknown][] | null {
  const type = rowIn(item);
  if (!type) return null;
  const attrs = [...type._map].map(
    ([key, entry]) => [key, entry.content.getContent()[0]] as [string, unknown]
  );
  return attrs.some(([key, value]) => key === '__type' && value)
    ? attrs
    : PLAIN_ROW;
}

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

/**
 * Remembers what was beside each item when it was deleted, so undo can put it back there. The deleted items around it
 * do not tell. They include letters that had left the row before the item came, and letters that went elsewhere since.
 */
export function createPlaceLog() {
  const places = createStretchIndex<Place>({ steps: 0 });
  let time = 0;

  const stretchOf = (id: ID) =>
    places.near(id).find((stretch) => covers(stretch, id));

  return {
    /** Call it before Yjs discards what the transaction deleted. */
    record(transaction: Transaction) {
      const { beforeState, deleteSet } = transaction;
      time++;
      const wasThere = ({ id, deleted }: Item) =>
        id.clock < (beforeState.get(id.client) ?? 0) &&
        (!deleted || isDeleted(deleteSet, id));
      iterateDeletedStructs(transaction, deleteSet, (item) => {
        if (!(item instanceof Item) || item.parentSub !== null) return;
        if (!(item.parent instanceof XmlText) || !wasThere(item)) return;
        if (stretchOf(item.id)) return;
        let { left, right } = item;
        while (left && !wasThere(left)) left = left.left;
        let before = left;
        while (
          before &&
          (!wasThere(before) || !isDeleted(deleteSet, before.id))
        ) {
          before = before.left;
        }
        const isLetter = textOf(item) !== null;
        let next = right;
        while (next && !wasThere(next)) next = next.right;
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
        places.add(item.id, item.length, {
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
          rowAttributes: rowAttributesOf(item),
          time,
        });
      });
    },

    /** Whether the letter was the first of those that went from one place together. */
    isFirst: (id: ID) => stretchOf(id)?.start === id.clock,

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
