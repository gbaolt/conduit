import {
  compareIDs,
  ContentDeleted,
  ContentString,
  ContentType,
  createDeleteSet,
  createID,
  type Doc,
  findIndexSS,
  getItem,
  getItemCleanEnd,
  getItemCleanStart,
  getState,
  type ID,
  Item,
  Map as YMap,
  mergeDeleteSets,
  type Transaction,
  XmlText,
} from 'yjs';

import { forgetPositions, markRedone } from './canvas-yjs-internals';

/** Names a letter in a set or a map. */
export const keyOf = ({ client, clock }: ID) => `${client}:${clock}`;

/** `length` letters that one client numbered in a row, starting at `from`. */
export type Stretch = { from: ID; length: number };

export const idAt = ({ client, clock }: ID, offset: number) =>
  createID(client, clock + offset);

/** These letters as a set to look ids up in, or to delete. */
export const deleteSetOf = (letters: Stretch[]) => {
  const set = createDeleteSet();
  for (const { from, length } of letters) {
    const stretches = set.clients.get(from.client) ?? [];
    set.clients.set(from.client, stretches);
    stretches.push({ clock: from.clock, len: length });
  }
  // Yjs looks ids up by halves, and this sorts them.
  return mergeDeleteSets([set]);
};

type DeleteSet = ReturnType<typeof deleteSetOf>;

export const stretchesOf = ({ clients }: DeleteSet): Stretch[] =>
  [...clients].flatMap(([client, stretches]) =>
    stretches.map(({ clock, len }) => ({
      from: createID(client, clock),
      length: len,
    }))
  );

/** The same letters in as few stretches as possible. */
export const joinStretches = (letters: Stretch[]) =>
  stretchesOf(deleteSetOf(letters));

/** `ids` without some of them. */
export const without = (ids: DeleteSet, some: DeleteSet) => {
  const rest = createDeleteSet();
  for (const [client, stretches] of ids.clients) {
    const gone = some.clients.get(client) ?? [];
    const kept: { clock: number; len: number }[] = [];
    for (const { clock, len } of stretches) {
      let from = clock;
      for (const cut of gone) {
        if (cut.clock + cut.len <= from || cut.clock >= clock + len) continue;
        if (cut.clock > from) kept.push({ clock: from, len: cut.clock - from });
        from = cut.clock + cut.len;
      }
      if (from < clock + len)
        kept.push({ clock: from, len: clock + len - from });
    }
    if (kept.length > 0) rest.clients.set(client, kept);
  }
  return rest;
};

export const textOf = ({ content }: Item) =>
  content instanceof ContentString ? content.str : null;

/**
 * Whether an item is or was text. Yjs discards what deleted text said. It does so for a deleted node too, but the
 * node's attributes come right after it and are no items any more, so nobody takes the two for one text.
 */
export const wasText = ({ content }: Item) =>
  content instanceof ContentString || content instanceof ContentDeleted;

/** `@lexical/yjs` stores a text node as a map, with the node's letters right after it. */
export const isTextNode = ({ content }: Item) =>
  content instanceof ContentType &&
  content.type instanceof YMap &&
  content.type._map.get('__type')?.content.getContent()[0] !== 'linebreak';

/** The nearest text node at or in front of an item. `isDeletedToo` also finds one that is gone. */
export function textNodeBefore(from: Item, isDeletedToo = false) {
  let node: Item | null = from;
  while (node && (!isTextNode(node) || (node.deleted && !isDeletedToo))) {
    node = node.left;
  }
  return node;
}

/** The nearest item at or in front of this one that is there and is not text. */
export function skipText(from: Item | null) {
  let item = from;
  while (item && (item.deleted || textOf(item) !== null)) item = item.left;
  return item;
}

/** The attributes of a text node, also of a deleted one if Yjs still has them. */
export function attributesOf({ content }: Item) {
  const attributes = [...(content as ContentType).type._map].map(
    ([key, item]) => [key, item.content.getContent()[0]] as [string, unknown]
  );
  return attributes.some(([key, value]) => key === '__type' && value)
    ? attributes
    : PLAIN_TEXT;
}

/** Whether Lexical would join two text nodes with these attributes when nothing is between them. */
export const hasSameAttributes = (
  some: [string, unknown][],
  others: [string, unknown][]
) => {
  const values = new Map(others);
  return (
    some.length === others.length &&
    some.every(([key, value]) => values.get(key) === value)
  );
};

export const PLAIN_TEXT: [string, unknown][] = [
  ['__type', 'text'],
  ['__format', 0],
  ['__style', ''],
  ['__mode', 0],
  ['__detail', 0],
];

export const PLAIN_ROW: [string, unknown][] = [
  ['__type', 'paragraph'],
  ['__format', 0],
  ['__style', ''],
  ['__indent', 0],
  ['__dir', null],
  ['__textFormat', 0],
  ['__textStyle', ''],
];

export const isLive = (doc: Doc, id: ID) => !getItem(doc.store, id).deleted;

/** The items one client added in this transaction. */
export function insertedBy(client: number, { doc, beforeState }: Transaction) {
  const before = beforeState.get(client) ?? 0;
  if (getState(doc.store, client) === before) return [];
  const structs = doc.store.clients.get(client)!;
  return structs
    .slice(findIndexSS(structs, before))
    .filter((struct) => struct instanceof Item);
}

/** Deletes an item without going through its row. */
export function removeItem(item: Item, transaction: Transaction) {
  item.delete(transaction);
  forgetPositions(item.parent as XmlText);
}

/**
 * Deletes letters by their ids. `row.delete` takes an index instead, and to find that for each letter of a long
 * row means reading the row once per letter. A stretch goes as a whole, since Yjs cuts an item for each part of it.
 */
export function removeLetters(
  { from, length }: Stretch,
  transaction: Transaction
) {
  const { store } = transaction.doc;
  for (let i = 0; i < length; ) {
    const id = idAt(from, i);
    const item = getItem(store, id);
    const size = Math.min(length - i, item.id.clock + item.length - id.clock);
    i += size;
    if (item.deleted) continue;
    getItemCleanEnd(transaction, store, idAt(id, size - 1));
    removeItem(getItemCleanStart(transaction, id), transaction);
  }
}

/** The row or link that a letter is in, even after someone deleted the letter. */
export const rowOf = (doc: Doc, id: ID) => {
  const item = getItem(doc.store, id);
  return item instanceof Item && item.parent instanceof XmlText
    ? item.parent
    : null;
};

export const copyAttributes = (from: XmlText, to: XmlText) => {
  for (const [key, value] of Object.entries<unknown>(from.getAttributes())) {
    const copy = value instanceof YMap ? value.clone() : value;
    to.setAttribute(key, copy as string);
  }
};

/** Writes what is still there of these items at the end of a row. Returns where each letter went. */
export function copyItems(items: Item[], row: XmlText, doc: Doc) {
  const links: [ID, ID][] = [];
  for (const item of items) {
    if (item.deleted) continue;
    const text = textOf(item);
    if (text !== null) {
      const to = createID(doc.clientID, getState(doc.store, doc.clientID));
      row.insert(row.length, text);
      for (let i = 0; i < text.length; i++) {
        links.push([idAt(item.id, i), idAt(to, i)]);
      }
    } else if (item.content instanceof ContentType) {
      const { type } = item.content;
      if (type instanceof XmlText) {
        const inner = new XmlText();
        row.insertEmbed(row.length, inner);
        copyAttributes(type, inner);
        for (const link of copyItems(itemsFrom(type._start), inner, doc)) {
          links.push(link);
        }
      } else {
        row.insertEmbed(row.length, type.clone());
      }
    }
  }
  return links;
}

export const itemsFrom = (start: Item | null) => {
  const items: Item[] = [];
  for (let item = start; item; item = item.right) items.push(item);
  return items;
};

/** Every item of text in a row and the rows inside it, in order. */
export function* textItems(row: XmlText): Generator<Item> {
  for (const item of itemsFrom(row._start)) {
    if (textOf(item) !== null) yield item;
    const { type } = item.content as Partial<ContentType>;
    if (type instanceof XmlText) yield* textItems(type);
  }
}

/** Whether nothing but text comes before this letter in its row. */
export function isAfterText(doc: Doc, id: ID) {
  let item = (getItem(doc.store, id) as Item).left;
  while (item && (item.deleted || textOf(item) !== null || isTextNode(item))) {
    item = item.left;
  }
  return !item;
}

/**
 * Whether a row break put this letter at the start of its row, on its own or with the letters in front of it. A join
 * puts letters after text that was there before.
 */
export function isFromBreak(doc: Doc, letter: ID) {
  for (let id: ID | null = letter; id; ) {
    const item = getItem(doc.store, id);
    if (!(item instanceof Item)) return true;
    const { origin } = item;
    if (!origin) return true;
    const left = getItem(doc.store, origin);
    if (!(left instanceof Item)) return true;
    const isWritten = compareIDs(origin, idAt(item.id, -1));
    if (textOf(left) !== null && !isWritten) return false;
    id = left.id;
  }
  return true;
}

/** Whether a row holds no letters. The split that moved them leaves its copies of line breaks and links behind. */
const isEmpty = (row: XmlText): boolean =>
  itemsFrom(row._start).every(({ content, deleted }) => {
    if (deleted) return true;
    if (!(content instanceof ContentType)) return false;
    const { type } = content;
    return type instanceof YMap || (type instanceof XmlText && isEmpty(type));
  });

/** Where an item is in its row, or a row among its siblings. */
export const indexIn = (row: XmlText, target: Item) => {
  let index = 0;
  for (let item = row._start; item && item !== target; item = item.right) {
    if (!item.deleted) index += item.length;
  }
  return index;
};

export function removeIfEmpty(row: XmlText) {
  const { _item: item, parent } = row;
  if (!item || item.deleted || !(parent instanceof XmlText)) return;
  if (isEmpty(row)) parent.delete(indexIn(parent, item), 1);
}

/** The live item right after this many letters and nodes of a row, and the text node that holds what is before it. */
export function itemsAt(row: XmlText, index: number) {
  let node: Item | null = null;
  let at = 0;
  for (let item = row._start; item; item = item.right) {
    if (item.deleted) continue;
    // Several letters are one item, and the place can be between them.
    if (at + item.length > index) return { node, next: item };
    at += item.length;
    if (textOf(item) === null) node = isTextNode(item) ? item : null;
  }
  return { node, next: null };
}

/**
 * Types text at a place, with a text node of these attributes to hold it. Lexical would join two like nodes side by
 * side. That is an edit, and an edit empties the redo stack, so the text goes into such a node if one is there.
 * Returns the id of the first letter.
 */
export function insertText(
  row: XmlText,
  index: number,
  text: string,
  attributes: [string, unknown][]
) {
  const { node, next } = itemsAt(row, index);
  const doc = row.doc!;
  const type = (at: number) => {
    const first = createID(doc.clientID, getState(doc.store, doc.clientID));
    row.insert(at, text);
    return first;
  };
  const isLike = (item: Item | null) =>
    item !== null &&
    isTextNode(item) &&
    hasSameAttributes(attributesOf(item), attributes);
  if (isLike(node)) return type(index);
  if (isLike(next)) return type(index + 1);
  row.insertEmbed(index, new YMap(attributes));
  const first = type(index + 1);
  if (node && next && textOf(next) !== null) {
    row.insertEmbed(index + 1 + text.length, new YMap(attributesOf(node)));
  }
  return first;
}

/** The attributes of the text node that holds a letter. */
export function nodeAttributesOf(letter: Item) {
  const node = textNodeBefore(letter);
  return node ? attributesOf(node) : PLAIN_TEXT;
}

/** How far into its row a letter is. */
export const offsetOf = (doc: Doc, id: ID) => {
  const item = getItem(doc.store, id) as Item;
  return indexIn(item.parent as XmlText, item) + id.clock - item.id.clock;
};

/**
 * Moves a letter and all that follows it in its row to a new row below. The new row replaces the sibling that held
 * `gone`, a deleted copy of the letter, and takes along what was typed before that copy. Returns where each letter
 * went.
 */
export function splitRow(letter: ID, gone: ID, transaction: Transaction) {
  const { doc } = transaction;
  const first = getItemCleanStart(transaction, letter);
  const row = first.parent as XmlText;
  const parent = row.parent as XmlText;
  const old = getItem(doc.store, gone).parent as XmlText;
  const node = skipText(first.left);
  const rest = itemsFrom(first);
  const below = new XmlText();
  parent.insertEmbed(indexIn(parent, row._item!) + 1, below);
  copyAttributes(old, below);
  const typed = itemsFrom(old._start);
  typed.length = typed.indexOf(getItem(doc.store, gone));
  const links = copyItems(
    [...typed, ...(node ? [node] : []), ...rest],
    below,
    doc
  );
  const index = offsetOf(doc, letter);
  row.delete(index, row.length - index);
  // A text node stays for the letters typed after `gone`. Without any, `tidyRows` takes it out.
  for (const item of typed) {
    if (textOf(item) !== null && !item.deleted) removeItem(item, transaction);
  }
  removeIfEmpty(old);
  return links;
}

/** A row that one of this client's Enters made, and the row that someone else's Enter put in front of it. */
export type Overtaken = { row: Item; front: Item };

/** The row that an item is, or null for anything else. */
export const rowIn = ({ content }: Item) =>
  content instanceof ContentType && content.type instanceof XmlText
    ? content.type
    : null;

/**
 * This client's row breaks that a row from the end of the same row got in front of. Both people put their new row
 * after the same one, and Yjs orders the two by client id. The row from the end belongs below the text.
 * `isMoved` tells whether a letter came from another row, and `originsOf` where it was before. Either person can have
 * pressed Enter more than once. Then all rows that this client made there go in front of all the blank ones. They come
 * in document order, and moving them one after another keeps it.
 */
export function findOvertaken(
  transaction: Transaction,
  isMoved: (letter: ID) => boolean,
  originsOf: (letter: ID) => ID[]
) {
  const { doc } = transaction;
  const found = new Map<Item, Item>();
  const holdsMoved = (row: XmlText) =>
    itemsFrom(row._start).some(
      (item) => textOf(item) !== null && isMoved(item.id)
    );
  const isNew = ({ client, clock }: ID) =>
    clock >= (transaction.beforeState.get(client) ?? 0);
  // Text typed there does not matter. Its author may have got the split before typing, and then only this side can tell.
  const isAddedAtEnd = (item: Item) => {
    if (item.id.client === doc.clientID || item.deleted) return false;
    if (!isNew(item.id)) return false;
    const row = rowIn(item);
    return (
      row !== null &&
      ![...textItems(row)].some(({ id, deleted }) => !deleted && isMoved(id))
    );
  };
  const itemAt = (id: ID | null) => id && getItem(doc.store, id);
  /** How far into `above` a letter was, or `Infinity` if it came from another row. Deleted letters count. */
  const placeIn = (above: XmlText | null, letter: ID | undefined) => {
    const from =
      above &&
      letter &&
      originsOf(letter).find((id) => rowOf(doc, id) === above);
    if (!from) return Infinity;
    const item = getItem(doc.store, from) as Item;
    let place = from.clock - item.id.clock;
    for (let left = item.left; left; left = left.left) place += left.length;
    return place;
  };
  /** Where the first and the last letter that a break moved to this row were. */
  const spanOf = (row: Item, above: XmlText | null) => {
    const letters = itemsFrom(rowIn(row)!._start)
      .filter(wasText)
      .flatMap(({ id, length }) => [id, idAt(id, length - 1)])
      .filter(isMoved);
    return {
      first: placeIn(above, letters[0]),
      last: placeIn(above, letters.at(-1)),
    };
  };
  /** The rows this client made out of the row above `front`, if neither person knew of the other's Enter. */
  const findCrossing = (front: Item) => {
    // The author of `front` had not seen the rows in front of the one that was below it then.
    let below = front.rightOrigin;
    while (below && isNew(below)) below = getItem(doc.store, below).rightOrigin;
    const end = itemAt(below);
    // A break in a row that a break made has that row as its origin, even if the row is gone by now.
    const family = new Set([itemAt(front.origin)]);
    const placed = new Set<Item | null>();
    const rows: Item[] = [];
    for (let row = front.right; row && row !== end; row = row.right) {
      if (row.id.client === doc.clientID) {
        // Someone who saw this row put theirs in front of it on purpose.
        if (placed.has(row)) break;
        if (!row.origin || !family.has(itemAt(row.origin))) continue;
        family.add(row);
        if (!row.deleted && rowIn(row)) rows.push(row);
      } else if (rows.length > 0) {
        if (!row.deleted) placed.add(itemAt(row.rightOrigin));
      } else if (!row.deleted && !isAddedAtEnd(row)) {
        break;
      }
    }
    return rows;
  };
  for (const client of doc.store.clients.keys()) {
    for (const front of insertedBy(client, transaction)) {
      // This client cannot have split a row that just arrived.
      if (!front.origin || isNew(front.origin) || !isAddedAtEnd(front)) {
        continue;
      }
      const rows = findCrossing(front);
      if (!rows.some((row) => holdsMoved(rowIn(row)!))) continue;
      const above = rowIn(getItem(doc.store, front.origin) as Item);
      const { first, last } = spanOf(front, above);
      // A split can have made `front`, and a cut or a crossing split emptied it. Then only the rows with text from
      // further left go in front of it.
      const isFurtherLeft = (row: Item) => {
        const span = spanOf(row, above);
        return span.first === first ? span.last < last : span.first < first;
      };
      while (first < Infinity && rows.length > 0) {
        if (isFurtherLeft(rows.at(-1)!)) break;
        rows.pop();
      }
      const parent = front.parent as XmlText;
      for (const row of rows) {
        const other = found.get(row);
        if (other && indexIn(parent, other) < indexIn(parent, front)) continue;
        // Without this, the row would keep its earlier place in the map.
        found.delete(row);
        found.set(row, front);
      }
    }
  }
  return [...found].map(([row, front]): Overtaken => ({ row, front }));
}

/** Moves a row to an index of its parent. Returns where each letter went. */
function moveRow(row: Item, index: number, doc: Doc) {
  const parent = row.parent as XmlText;
  const old = rowIn(row)!;
  const moved = new XmlText();
  parent.insertEmbed(index, moved);
  copyAttributes(old, moved);
  const links = copyItems(itemsFrom(old._start), moved, doc);
  // Undo of a break inside this row brings text back to it, and has to find the new row and the letters beside it.
  markRedone(row, moved._item!.id);
  for (const [from, to] of links) {
    const item = getItem(doc.store, from);
    if (compareIDs(item.id, from)) markRedone(item, to);
  }
  parent.delete(indexIn(parent, row), 1);
  return links;
}

/** Moves a row in front of the one that got before it. Returns where each letter went. */
export const moveInFront = ({ row, front }: Overtaken, doc: Doc) =>
  moveRow(row, indexIn(row.parent as XmlText, front), doc);

/** Rows from the end of a row, and the last row of a split of that row that they got in front of. */
export type Overtaking = { rows: Item[]; last: Item };

const hasText = (row: XmlText) =>
  [...textItems(row)].some(({ deleted }) => !deleted);

/**
 * This client's rows with text that got in front of a row that someone else's Enter split off, the other side of
 * `findOvertaken`. The order check would move only their letters, into the row above, and leave the row blank.
 * `originsOf` tells where a letter was before.
 */
export function findOvertaking(
  transaction: Transaction,
  originsOf: (letter: ID) => ID[]
) {
  const { doc } = transaction;
  const found: Overtaking[] = [];
  // A split leaves the row there, though a break that was undone and redone has deleted rows in between. A row that is
  // gone was made into another kind, such as a list, or joined to the one above.
  const findSource = (id: ID | null) => {
    for (let at = id; at; ) {
      const row = getItem(doc.store, at);
      if (!(row instanceof Item)) return null;
      if (!row.deleted) return rowIn(row);
      at = row.origin;
    }
    return null;
  };
  for (const client of doc.store.clients.keys()) {
    for (const split of insertedBy(client, transaction)) {
      const { origin, rightOrigin } = split;
      const own = rowIn(split);
      const above = own && origin && getItem(doc.store, origin);
      const source = own && findSource(origin);
      if (!own || !source) continue;
      const holdsSource = (row: XmlText) =>
        [...textItems(row)].some(({ id }) =>
          originsOf(id).some((from) => rowOf(doc, from) === source)
        );
      const rows: Item[] = [];
      let first: Item | null = null;
      for (let item = split.left; item && item !== above; item = item.left) {
        if (item.id.client === client) break;
        if (!item.deleted) rows.unshift(item);
        first = item;
      }
      if (rows.some(({ id }) => id.client !== doc.clientID)) continue;
      // Someone who saw the split would have put their row in front of it on purpose.
      const isCrossing =
        first &&
        compareIDs(first.origin, origin) &&
        compareIDs(first.rightOrigin, rightOrigin);
      const inner = rows.flatMap((item) => rowIn(item) ?? []);
      // `findOvertaken` alone moves blank rows, since a caret in one has no letter to follow.
      if (!isCrossing || !inner.some(hasText)) continue;
      if (!holdsSource(own)) continue;
      if (inner.length < rows.length || inner.some(holdsSource)) continue;
      let last = split;
      for (let next = last.right; next; next = next.right) {
        if (next.id.client !== client || !compareIDs(next.origin, last.id)) {
          break;
        }
        last = next;
      }
      found.push({ rows, last });
    }
  }
  return found;
}

/** Moves a row behind another one. Returns where each letter went. */
export const moveBehind = (row: Item, last: Item, doc: Doc) =>
  moveRow(
    row,
    indexIn(row.parent as XmlText, last) + (last.deleted ? 0 : 1),
    doc
  );

/**
 * Takes out each text node this client just added right after the text of a like one, whose letters then count as its
 * own. Lexical joins two such nodes by itself, and the binding cannot follow that for nodes that came in one edit.
 */
export function joinNewNodes(transaction: Transaction) {
  for (const item of insertedBy(transaction.doc.clientID, transaction)) {
    if (item.deleted || !isTextNode(item)) continue;
    const left = skipText(item.left);
    if (!left || !isTextNode(left)) continue;
    if (hasSameAttributes(attributesOf(left), attributesOf(item))) {
      removeItem(item, transaction);
    }
  }
}

/** What `tidyRows` took out of the rows. */
export type Untidy = { letters: Stretch[]; nodes: Stretch[] };

/**
 * Deletes letters that have no text node before them and text nodes that have no letters, inside the transaction
 * that left them so. The binding counts such letters as part of the next node. Lexical removes such a node by
 * itself and joins its neighbors, while the binding still counts it. Either way every later edit in that row
 * lands in the wrong place.
 */
export function tidyRows(transaction: Transaction): Untidy {
  const rows = new Set<XmlText>();
  const visit = (item: Item) => {
    if (textOf(item) === null && !isTextNode(item)) return;
    const { parent } = item;
    if (parent instanceof XmlText && !parent._item?.deleted) rows.add(parent);
  };
  const { store } = transaction.doc;
  for (const client of store.clients.keys()) {
    for (const item of insertedBy(client, transaction)) visit(item);
  }
  for (const [client, deletes] of transaction.deleteSet.clients) {
    for (const { clock, len } of deletes) {
      for (let at = clock; at < clock + len; ) {
        const struct = getItem(store, createID(client, at));
        if (struct instanceof Item) visit(struct);
        at = struct.id.clock + struct.length;
      }
    }
  }
  const removed: Untidy = { letters: [], nodes: [] };
  const remove = (item: Item, from: Stretch[]) => {
    removeItem(item, transaction);
    from.push({ from: item.id, length: item.length });
  };
  for (const row of rows) {
    let hasNode = false;
    let emptyNode: Item | null = null;
    for (let item = row._start; item; item = item.right) {
      if (item.deleted) continue;
      if (textOf(item) === null) {
        if (
          emptyNode &&
          isTextNode(item) &&
          hasSameAttributes(attributesOf(emptyNode), attributesOf(item))
        ) {
          // Lexical joins two like nodes into the first. Removing the first here would leave neither.
          remove(item, removed.nodes);
          continue;
        }
        if (emptyNode) remove(emptyNode, removed.nodes);
        hasNode = isTextNode(item);
        emptyNode = hasNode ? item : null;
      } else if (hasNode) {
        emptyNode = null;
      } else {
        remove(item, removed.letters);
      }
    }
    if (emptyNode) remove(emptyNode, removed.nodes);
  }
  return removed;
}
