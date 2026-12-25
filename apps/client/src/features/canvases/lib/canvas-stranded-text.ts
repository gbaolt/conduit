import {
  compareIDs,
  type ContentType,
  createAbsolutePositionFromRelativePosition,
  createID,
  createRelativePositionFromJSON,
  type Doc,
  getItem,
  getState,
  type ID,
  isDeleted,
  Item,
  iterateDeletedStructs,
  Map as YMap,
  type Transaction,
  XmlText,
} from 'yjs';

import type { MoveIndex } from './canvas-move-index';
import {
  changedLog,
  type Move,
  REPAIR,
  toMoves,
  toStretches,
} from './canvas-move-log';
import {
  attributesOf,
  copyAttributes,
  hasSameAttributes,
  idAt,
  indexIn,
  insertedBy,
  isLineBreak,
  isLive,
  isTextNode,
  itemsAt,
  offsetOf,
  PLAIN_ROW,
  removeItem,
  removeLetters,
  rowOf,
  skipText,
  type Stretch,
  textNodeBefore,
  textOf,
  wasText,
} from './canvas-text-rows';

/** A place next to a letter that moved. */
export type Beside = { letter: ID; side: 'before' | 'after' };

/** What a removed node or row was, to put it back. */
type Removed = { id: ID; attributes: [string, unknown][] };

type RemovedRow = Removed & {
  /** Set when the list around the row is gone too, with a letter of each row before and after, nearest first. */
  list: { id: ID; before: ID[]; after: ID[] } | null;
};

/** Letters this client typed whose neighbors moved away, or whose text node is gone. */
export type Stranded = {
  text: string;
  ids: ID[];
  /** The letter they were typed after, if it moved. */
  left: ID | null;
  /** All letters of their row, which had these at `at`. More of them can move before these are placed. */
  letters: ID[];
  at: number;
  /** The removed text node, and its row if that is gone too, to put back when no neighbor moved. */
  node: Removed | null;
  row: RemovedRow | null;
  /** Set when a line break and any own items right after it were stranded behind moved text. */
  lineBreak?: { item: Item; following: Item[] };
};

const readRemoved = ({ id, content }: Item): Removed => ({
  id,
  attributes: [...(content as ContentType).type._map].map(([key, item]) => [
    key,
    item.content.getContent()[0],
  ]),
});

function readRemovedRow(row: Item, index: MoveIndex): RemovedRow {
  let list = row;
  for (let item: Item | null = row; item?.deleted; ) {
    list = item;
    item = (item.parent as XmlText)._item;
  }
  const removed = readRemoved(row);
  if (list === row) return { ...removed, list: null };
  const beside = (side: 'left' | 'right') => {
    const letters: ID[] = [];
    for (let next = row[side]; next; next = next[side]) {
      const { type } = next.content as Partial<ContentType>;
      if (!(type instanceof XmlText)) continue;
      const letter = findMovedLetter(type, index);
      if (letter) letters.push(letter);
    }
    return letters;
  };
  return {
    ...removed,
    list: { id: list.id, before: beside('left'), after: beside('right') },
  };
}

function findMovedLetter(row: XmlText, index: MoveIndex) {
  for (let item = row._start; item; item = item.right) {
    if (textOf(item) === null) continue;
    for (let i = 0; i < item.length; i++) {
      const id = idAt(item.id, i);
      if (index.linksFrom(id).length > 0) return id;
    }
  }
  return null;
}

/** Rows where text moved away or a text node went. */
export function changedRows(transaction: Transaction) {
  const hasMoves = changedLog(transaction);
  const rows = new Set<XmlText>();
  iterateDeletedStructs(transaction, transaction.deleteSet, (struct) => {
    if (!(struct instanceof Item) || !(struct.parent instanceof XmlText)) {
      return;
    }
    if (isTextNode(struct) || (hasMoves && textOf(struct) !== null)) {
      rows.add(struct.parent);
    }
  });
  return rows;
}

/**
 * Whether one client typed these two letters and all that it numbered between them as text. They then came in one
 * edit, which put each of them where it belongs.
 */
function isOneText(doc: Doc, some: ID, other: ID) {
  if (some.client !== other.client) return false;
  const end = Math.max(some.clock, other.clock);
  for (let clock = Math.min(some.clock, other.clock); clock <= end; ) {
    const item = getItem(doc.store, createID(some.client, clock));
    if (!(item instanceof Item) || !wasText(item)) return false;
    clock = item.id.clock + item.length;
  }
  return true;
}

/** Finds the letter that another one was typed after, if it moved. The letters between them are gone. */
function createLeftFinder(doc: Doc, index: MoveIndex) {
  /** The answer for each letter passed, since many letters can follow the same long stretch of erased text. */
  const known = new Map<string, ID | null>();
  return (letter: ID) => {
    const passed: string[] = [];
    let moved: ID | null = null;
    for (let id = letter; ; ) {
      const item = getItem(doc.store, id);
      if (!(item instanceof Item)) break;
      // Yjs keeps what an item was inserted after, wherever other edits put the two since.
      const left = id.clock > item.id.clock ? idAt(id, -1) : item.origin;
      if (!left) break;
      const copies = index.linksFrom(left);
      if (copies.length > 0) {
        const isPlaced = copies.some((copy) => isOneText(doc, letter, copy));
        if (index.hasLeft(left) && !isPlaced) moved = left;
        break;
      }
      const before = getItem(doc.store, left);
      if (!(before instanceof Item) || !before.deleted || isTextNode(before)) {
        break;
      }
      const key = `${left.client}:${left.clock}`;
      const answer = known.get(key);
      if (answer !== undefined) {
        moved = answer;
        break;
      }
      passed.push(key);
      id = left;
    }
    for (const key of passed) known.set(key, moved);
    return moved;
  };
}

/** Finds the letter that another one was typed in front of, if it moved. Only for the first letter of a text. */
function movedRightOf(
  { id, origin, rightOrigin }: Item,
  doc: Doc,
  index: MoveIndex
) {
  const start = origin && getItem(doc.store, origin);
  const isFirst = start instanceof Item && isTextNode(start);
  // Undo knows where a letter goes that it brings back.
  if (!isFirst || !rightOrigin || index.isRestored(id)) return null;
  return index.hasLeft(rightOrigin) ? rightOrigin : null;
}

/**
 * Letters of other people that arrived where the text they were typed beside no longer is. Their authors have yet to
 * move them there. `isUnplaced` tells which letters were found so before.
 */
export function findUnplaced(
  transaction: Transaction,
  index: MoveIndex,
  isUnplaced: (letter: ID) => boolean
) {
  const { doc } = transaction;
  const movedLeftOf = createLeftFinder(doc, index);
  const unplaced: Stretch[] = [];
  let last: ID | null = null;
  for (const client of doc.store.clients.keys()) {
    if (client === doc.clientID) continue;
    for (const item of insertedBy(client, transaction)) {
      if (item.deleted || textOf(item) === null || index.isCopy(item.id)) {
        continue;
      }
      const found = { from: item.id, length: item.length };
      const { origin } = item;
      // What was typed after such a letter goes where that one goes.
      if (origin && (compareIDs(origin, last) || isUnplaced(origin))) {
        unplaced.push(found);
        last = item.lastId;
        continue;
      }
      const left = movedLeftOf(item.id);
      const right = left ? null : movedRightOf(item, doc, index);
      const beside = left ?? right;
      if (!beside) continue;
      let next = left ? item.left : item.right;
      while (next?.deleted) next = left ? next.left : next.right;
      const isPlaced = compareIDs(
        index.settle(beside).latest,
        next && (left ? next.lastId : next.id)
      );
      if (isPlaced) continue;
      unplaced.push(found);
      last = item.lastId;
    }
  }
  return unplaced;
}

/** Whether a letter was typed in this row or came from another one, and never was here before. */
const isNewTo = (row: XmlText, letter: ID, doc: Doc, index: MoveIndex) =>
  index.originsOf(letter).every((id) => rowOf(doc, id) !== row);

/** The stranded letters of a row. `sent` is what the senders of this edit deleted. */
export function findStranded(
  row: XmlText,
  { deleteSet, doc, origin }: Transaction,
  sent: Transaction['deleteSet'][],
  index: MoveIndex
) {
  const rowIsGone = row._item?.deleted === true;
  let hasNode = false;
  let goneNode: Item | null = null;
  let live: ID | null = null;
  let run: Stranded | null = null;
  const letters: ID[] = [];
  const found: Stranded[] = [];
  const movedLeftOf = createLeftFinder(doc, index);

  /** Whether the letter was still there for this client when the edit arrived. */
  const wasLive = (item: Item, id: ID) => {
    if (!item.deleted) return true;
    // A repair only deletes what has to go.
    if (origin === REPAIR || !isDeleted(deleteSet, id)) return false;
    // A row takes the letters in it along. The sender only lists the ones it knew of.
    return index.wasHomeless(id) || !sent.some((set) => isDeleted(set, id));
  };

  for (let item = row._start; item; item = item.right) {
    const text = textOf(item);
    if (text === null && !item.deleted) {
      if (isLineBreak(item) && item.id.client === doc.clientID) {
        const left = movedLeftOf(item.id);
        const settled = left && index.settle(left).latest;
        const isBehind =
          settled &&
          isLive(doc, settled) &&
          (rowOf(doc, settled) !== row ||
            offsetOf(doc, settled) > indexIn(row, item));
        if (left && isBehind) {
          const following: Item[] = [];
          const ids: ID[] = [];
          let trailText = '';
          let next = item.right;
          while (next) {
            if (next.deleted) {
              next = next.right;
              continue;
            }
            if (next.id.client !== doc.clientID) break;
            const nextText = textOf(next);
            if (nextText === null && !isTextNode(next) && !isLineBreak(next))
              break;
            if (
              nextText !== null &&
              Array.from({ length: next.length }, (_, i) =>
                idAt(next!.id, i)
              ).some((id) => index.linksFrom(id).length > 0)
            ) {
              break;
            }
            following.push(next);
            if (nextText !== null) {
              trailText += nextText;
              for (let i = 0; i < next.length; i++) {
                ids.push(idAt(next.id, i));
              }
            }
            next = next.right;
          }
          found.push({
            text: trailText,
            ids,
            left,
            letters,
            at: letters.length,
            node: null,
            row: null,
            lineBreak: { item, following },
          });
          // Skip items already claimed by this stranded line break.
          if (following.length > 0) item = following.at(-1)!;
          hasNode = false;
          goneNode = null;
          live = null;
          run = null;
          continue;
        }
      }
      hasNode = isTextNode(item);
      goneNode = null;
      live = null;
      run = null;
      continue;
    }
    if (isTextNode(item)) {
      goneNode = item;
      continue;
    }
    for (let i = 0; i < item.length; i++) {
      const id = idAt(item.id, i);
      letters.push(id);
      if (index.linksFrom(id).length > 0) {
        run = null;
      } else if (text !== null && wasLive(item, id)) {
        const before = live;
        live = id;
        if (id.client !== doc.clientID) {
          run = null;
          continue;
        }
        if (!run) {
          let left = movedLeftOf(id);
          // A neighbor that moved to right here is where it should be.
          if (left && compareIDs(index.settle(left).latest, before)) {
            left = null;
          }
          const isHomeless = rowIsGone || !hasNode || item.deleted;
          if (!isHomeless && (!left || !isNewTo(row, id, doc, index))) {
            continue;
          }
          run = {
            text: '',
            ids: [],
            left,
            letters,
            at: letters.length - 1,
            node: goneNode && readRemoved(goneNode),
            row: rowIsGone ? readRemovedRow(row._item!, index) : null,
          };
          found.push(run);
        }
        run.text += text[i];
        run.ids.push(id);
      }
    }
  }
  return found;
}

/** Letters of this client that a repair just deleted, to put back if the copies that replace them go too. */
export function keepLetters(ids: ID[], doc: Doc) {
  const kept: Stranded[] = [];
  for (const id of ids) {
    const item = getItem(doc.store, id) as Item;
    const letter = textOf(item)![id.clock - item.id.clock]!;
    const last = kept.at(-1);
    if (last && compareIDs(last.ids.at(-1)!, idAt(id, -1))) {
      last.text += letter;
      last.ids.push(id);
      continue;
    }
    const node = textNodeBefore(item, true);
    kept.push({
      text: letter,
      ids: [id],
      left: null,
      letters: [],
      at: 0,
      node: node && readRemoved(node),
      row: null,
    });
  }
  return kept;
}

const rowPositionOf = (doc: Doc, id: ID) => {
  const at = createAbsolutePositionFromRelativePosition(
    createRelativePositionFromJSON({ item: id }),
    doc,
    // The index already tells where undo put a letter.
    false
  );
  if (!at || !(at.type instanceof XmlText) || at.type._item?.deleted) {
    return null;
  }
  return { row: at.type, index: at.index };
};

/** Whether a text node in front of this letter holds what is typed here. */
function isInNode(doc: Doc, id: ID) {
  const item = getItem(doc.store, id);
  const node = skipText(item instanceof Item ? item : null);
  return node !== null && isTextNode(node);
}

/** Where text beside a letter goes now, or null when no text node is there to hold it. */
export function positionBeside(
  { letter, side }: Beside,
  doc: Doc,
  index: MoveIndex
) {
  const id = index.settle(letter).latest;
  const at = rowPositionOf(doc, id);
  if (!at || !isInNode(doc, id)) return null;
  const past = side === 'after' && isLive(doc, id);
  return { row: at.row, index: at.index + (past ? 1 : 0) };
}

/** The place beside the nearest neighbor that moved and is still somewhere. */
function findPlace(
  { left, letters, at }: Stranded,
  doc: Doc,
  index: MoveIndex
) {
  const beside = (neighbors: ID[], side: Beside['side']) => {
    for (const letter of neighbors) {
      if (index.linksFrom(letter).length === 0) continue;
      const place = positionBeside({ letter, side }, doc, index);
      if (place) return place;
    }
    return null;
  };
  return (
    (left && beside([left], 'after')) ??
    beside(letters.slice(at), 'before') ??
    beside(letters.slice(0, at).reverse(), 'after')
  );
}

type Place = { row: XmlText; index: number };

const insertRow = ({ row, index }: Place) => {
  const inserted = new XmlText();
  row.insertEmbed(index, inserted);
  return inserted;
};

/** Puts a row back. When its list is gone too, it goes beside the text of its neighbors and becomes what they became. */
function restoreRow(
  { id, attributes, list }: RemovedRow,
  doc: Doc,
  index: MoveIndex
) {
  const at = rowPositionOf(doc, id);
  if (at) {
    const restored = insertRow(at);
    for (const [key, value] of attributes) {
      restored.setAttribute(key, value as string);
    }
    return restored;
  }
  if (!list) return null;
  for (const [letters, past] of [
    [list.before, 1],
    [list.after, 0],
  ] as const) {
    for (const letter of letters) {
      const neighbor = rowOf(doc, index.settle(letter).latest);
      const place = neighbor?._item && rowPositionOf(doc, neighbor._item.id);
      if (!place || neighbor._item!.deleted) continue;
      const restored = insertRow({ ...place, index: place.index + past });
      copyAttributes(neighbor, restored);
      return restored;
    }
  }
  const place = rowPositionOf(doc, list.id);
  if (!place) return null;
  const restored = insertRow(place);
  for (const [key, value] of PLAIN_ROW) {
    restored.setAttribute(key, value as string);
  }
  return restored;
}

/** The last place a letter was at before, if the row there is not gone. */
function findOrigin(letter: ID, doc: Doc, index: MoveIndex) {
  for (const id of index.originsOf(letter)) {
    const place = rowPositionOf(doc, id);
    if (place) return place;
  }
  return null;
}

/** Where to put letters that have no neighbor to follow, with a text node to hold them. */
function restorePlace(
  { ids, node, row }: Stranded,
  doc: Doc,
  index: MoveIndex
): Place | null {
  if (!node) return null;
  if (!row && isInNode(doc, ids[0]!)) return rowPositionOf(doc, ids[0]!);
  let place = row
    ? findOrigin(ids[0]!, doc, index)
    : rowPositionOf(doc, node.id);
  if (!place && row) {
    const restored = restoreRow(row, doc, index);
    place = restored && { row: restored, index: 0 };
  }
  if (!place) return null;
  const { node: inFront } = itemsAt(place.row, place.index);
  // Lexical would join a second node like it to the first. That is an edit, and an edit empties the redo stack.
  if (inFront && hasSameAttributes(attributesOf(inFront), node.attributes)) {
    return place;
  }
  place.row.insertEmbed(place.index, new YMap(node.attributes));
  return { ...place, index: place.index + 1 };
}

/** Types the letters again where their neighbors went, or puts them back. Nothing moves without a place. */
export function placeStranded(
  stranded: Stranded,
  transaction: Transaction,
  index: MoveIndex
): Move[] {
  const { ids, text, lineBreak } = stranded;
  const { doc } = transaction;
  if (lineBreak) {
    const { item, following } = lineBreak;
    if (item.deleted || !stranded.left) return [];
    const at = positionBeside(
      { letter: stranded.left, side: 'after' },
      doc,
      index
    );
    if (!at) return [];
    const { node, next } = itemsAt(at.row, at.index);
    let offset = at.index;
    at.row.insertEmbed(offset, (item.content as ContentType).type.clone());
    offset += 1;
    const links: [ID, ID][] = [];
    for (const part of following) {
      if (part.deleted) continue;
      const partText = textOf(part);
      if (partText !== null) {
        const first = createID(doc.clientID, getState(doc.store, doc.clientID));
        at.row.insert(offset, partText);
        for (let i = 0; i < partText.length; i++) {
          links.push([idAt(part.id, i), idAt(first, i)]);
        }
        offset += partText.length;
      } else if (isTextNode(part) || isLineBreak(part)) {
        at.row.insertEmbed(offset, (part.content as ContentType).type.clone());
        offset += 1;
      }
    }
    if (node && next && textOf(next) !== null) {
      at.row.insertEmbed(offset, new YMap(attributesOf(node)));
    }
    removeItem(item, transaction);
    for (const part of following) {
      if (!part.deleted) removeItem(part, transaction);
    }
    return toMoves(links);
  }
  const at =
    findPlace(stranded, doc, index) ?? restorePlace(stranded, doc, index);
  if (!at) return [];
  const clock = getState(doc.store, doc.clientID);
  at.row.insert(at.index, text);
  for (const one of toStretches(ids)) removeLetters(one, transaction);
  const first = { client: doc.clientID, clock };
  return toMoves(ids.map((id, i) => [id, idAt(first, i)]));
}
