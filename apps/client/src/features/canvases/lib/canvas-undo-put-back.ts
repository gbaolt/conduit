import {
  compareIDs,
  ContentDeleted,
  ContentString,
  ContentType,
  createID,
  type Doc,
  getItem,
  getItemCleanEnd,
  getItemCleanStart,
  getState,
  type ID,
  isDeleted,
  Item,
  iterateDeletedStructs,
  Map as YMap,
  type Transaction,
  type UndoManager,
  XmlText,
} from 'yjs';

import type { MoveIndex } from './canvas-move-index';
import {
  attributesOf,
  hasSameAttributes,
  idAt,
  indexIn,
  isTextNode,
  keyOf,
  PLAIN_ROW,
  PLAIN_TEXT,
  rowIn,
  rowOf,
  textNodeBefore,
  textOf,
  wasText,
} from './canvas-text-rows';
import type { Place, PlaceLog, RowMark } from './canvas-undo-places';
import {
  forgetPositions,
  keepContent,
  markRedone,
} from './canvas-yjs-internals';

/** One step of undo or redo. It deletes what is in `insertions` and brings back what is in `deletions`. */
export type UndoStep = UndoManager['undoStack'][number];

/** The items that hold these letters and nothing else. */
export function itemsIn(
  doc: Doc,
  from: ID,
  length: number,
  transaction: Transaction
) {
  getItemCleanEnd(transaction, doc.store, idAt(from, length - 1));
  getItemCleanStart(transaction, from);
  const items: Item[] = [];
  for (let at = 0; at < length; at += items.at(-1)!.length) {
    items.push(getItem(doc.store, idAt(from, at)) as Item);
  }
  return items;
}

/** Tells Yjs that these letters came back as the ones at `to`. */
export function bringBack(
  doc: Doc,
  from: ID,
  length: number,
  to: ID,
  transaction: Transaction
) {
  for (const item of itemsIn(doc, from, length, transaction)) {
    markRedone(item, idAt(to, item.id.clock - from.clock));
  }
}

/** Inserts right behind an item, or at the start of the row. A deleted item counts too, unlike in an index. */
function insertBehind(
  doc: Doc,
  left: Item | null,
  row: XmlText,
  content: Item['content'],
  transaction: Transaction
) {
  const right = left ? left.right : row._start;
  const item = new Item(
    createID(doc.clientID, getState(doc.store, doc.clientID)),
    left,
    left && left.lastId,
    right,
    right && right.id,
    row,
    null,
    content
  );
  item.integrate(transaction, 0);
  forgetPositions(row);
  keepContent(item);
  return item;
}

const newNode = (attributes: [string, unknown][]) =>
  new ContentType(new YMap(attributes));

/** A temporary row created on redo because the original row was deleted and no neighbor is live yet. */
export type WaitingRow = {
  row: XmlText;
  anchors: { id: ID; side: 'before' | 'after' }[];
};

/**
 * Brings back what a step deleted, each piece behind what was in front of it when it went. The last one to go comes
 * back first, so what was in front of each one is there again. Yjs would go by the deleted items around it, and those
 * can have been there at another time. Returns the letters that have nowhere to go, and any restored into a temporary
 * row waiting for their neighbors to come back.
 */
export function createPutBack(doc: Doc, index: MoveIndex, places: PlaceLog) {
  return (
    step: UndoStep,
    letters: { letter: ID; place: ID }[],
    transaction: Transaction,
    waitingRows?: WaitingRow[]
  ) => {
    type Piece = {
      item: Item;
      letter: ID;
      /** The last copy of the letter. It tells where the letter goes. */
      place: ID;
      length: number;
      where: Place;
    };
    const pieces: Piece[] = [];
    for (const { letter, place } of letters) {
      const last = pieces.at(-1);
      const item = getItem(doc.store, letter) as Item;
      if (
        last?.item === item &&
        compareIDs(letter, idAt(last.letter, last.length)) &&
        compareIDs(place, idAt(last.place, last.length)) &&
        !places.isFirst(place)
      ) {
        last.length++;
        continue;
      }
      const where = places.find(place);
      if (where) pieces.push({ item, letter, place, length: 1, where });
    }
    iterateDeletedStructs(transaction, step.deletions, (item) => {
      if (!(item instanceof Item) || !item.deleted || item.redone) return;
      if (item.parentSub !== null || textOf(item) !== null) return;
      if (isDeleted(step.insertions, item.id)) return;
      const where = places.find(item.id);
      const { id } = item;
      if (where && !(item.content instanceof ContentDeleted)) {
        pieces.push({ item, letter: id, place: id, length: 1, where });
      }
    });
    pieces.sort((a, b) => b.where.time - a.where.time);

    const waiting = new Map<string, Piece>();
    const keysOf = ({ letter, place, length }: Piece) =>
      [letter, place].map((id) => keyOf(idAt(id, length - 1)));
    for (const piece of pieces) {
      for (const key of keysOf(piece)) waiting.set(key, piece);
    }
    /** Where the letters came back whose last copy was someone else's. */
    const back = new Map<string, ID>();

    const isOwn = (id: ID) => isDeleted(step.insertions, id);
    const isThere = (item: Item) => !item.deleted && !isOwn(item.id);
    const isInRow = (item: Item) => {
      for (let row = (item.parent as XmlText)._item; row; ) {
        if (row.deleted || isOwn(row.id)) return false;
        row = (row.parent as XmlText)._item;
      }
      return true;
    };
    const lastCopy = (id: ID) => {
      let at = back.get(keyOf(id)) ?? id;
      let item = getItem(doc.store, at);
      while (item instanceof Item && item.deleted && item.redone) {
        at = idAt(item.redone, at.clock - item.id.clock);
        item = getItem(doc.store, at);
      }
      return at;
    };
    const canHoldNow = (id: ID) => {
      const item = getItem(doc.store, id);
      return item instanceof Item && !item.deleted && isInRow(item);
    };
    const findLetter = (id: ID) =>
      (index.placesOf(id)?.trail ?? [])
        .map(lastCopy)
        .filter((one) => !isOwn(one) && canHoldNow(one))
        .reduce<ID | null>(
          (last, one) =>
            last && index.compareRows(last, one) > 0 ? last : one,
          null
        );
    /** Where something that was beside a piece is now. `end` is a letter of a row. */
    const findNow = (id: ID, end: RowMark | null) => {
      const own = lastCopy(id);
      if (canHoldNow(own)) return own;
      const letter = findLetter(end ? end.letter : id);
      if (!end) return letter;
      let row = letter && rowOf(doc, letter);
      for (let i = 0; row && i < end.up; i++) {
        const { parent } = row;
        row = parent instanceof XmlText ? parent : null;
      }
      return row?._item?.id ?? null;
    };

    /** What was in front of a piece, the nearest first. */
    function* leftOf(place: ID) {
      let where = places.find(place);
      while (where?.left) {
        yield { id: where.left, end: where.leftEnd };
        if (where.before) yield { id: where.before, end: null };
        where = places.find(where.before ?? where.left);
      }
    }

    /**
     * The place of a piece behind its neighbor. That is where the old one was, if nothing but deleted items and what
     * this step deletes is in between. Two people who undo at the same moment then agree on it. What someone else put
     * there since stays in front too, since only the document tells the order of the two.
     */
    const findPlace = (left: Item | null, row: XmlText, piece: Piece) => {
      const { place, where } = piece;
      const gone = getItem(doc.store, place);
      const right = where.right && findNow(where.right, where.rightStart);
      const isNextHere = right !== null && rowOf(doc, right) === row;
      const next = right && getItem(doc.store, right);
      // Someone else can still bring this one back, and it goes in between.
      const near = where.left && getItem(doc.store, lastCopy(where.left));
      let behindNear = left;
      let last = left;
      let isInNode = false;
      for (let item = left ? left.right : row._start; item; item = item.right) {
        if (item === gone) return last;
        if (item.deleted) {
          if (!isInNode) last = item;
          if (item === near) behindNear = last;
          continue;
        }
        const isOthers = item.id.client !== doc.clientID;
        const canSkip = isOthers && (isNextHere || !where.right);
        if (item === next || (!isOwn(item.id) && !canSkip)) break;
        // A text node goes with the letters behind it.
        isInNode = isTextNode(item);
        if (!isInNode) last = item;
      }
      return behindNear;
    };

    const findSpot = (piece: Piece) => {
      const { item, place, letter, where } = piece;
      const isLetter = textOf(item) !== null;
      const spots = isLetter
        ? [place, ...index.originsOf(place), letter]
        : [place];
      const at = (left: Item | null, row: XmlText) => ({
        left: findPlace(left, row, piece),
        row,
      });
      for (const spot of spots) {
        for (const { id, end } of leftOf(spot)) {
          const now = findNow(id, end);
          if (!now) continue;
          const left = getItemCleanEnd(transaction, doc.store, now) as Item;
          return at(left, left.parent as XmlText);
        }
        const row = rowOf(doc, spot);
        if (!row) continue;
        if (!row._item) return at(null, row);
        const now = getItem(doc.store, lastCopy(row._item.id));
        if (now instanceof Item && isThere(now) && isInRow(now)) {
          return at(null, rowIn(now)!);
        }
      }
      if (!isLetter) return null;
      let right: ID | null = null;
      for (let id = where.right; id && !right; ) {
        right = findNow(id, null);
        id = places.find(id)?.right ?? null;
      }
      if (right) {
        const { left, parent } = getItemCleanStart(transaction, right);
        return { left, row: parent as XmlText };
      }
      // Neighbors deleted before this letter went are not in `where`, but still sit beside it in the deleted row.
      for (let prev = item.left; prev; prev = prev.left) {
        if (!wasText(prev)) continue;
        const now = findNow(prev.lastId, null);
        if (!now) continue;
        const left = getItemCleanEnd(transaction, doc.store, now) as Item;
        return at(left, left.parent as XmlText);
      }
      for (let next = item.right; next; next = next.right) {
        if (!wasText(next)) continue;
        const now = findNow(next.id, null);
        if (!now) continue;
        const { left, parent } = getItemCleanStart(transaction, now);
        return { left, row: parent as XmlText };
      }
      const oldRow = rowOf(doc, place);
      const oldItem = oldRow?._item;
      if (
        waitingRows &&
        oldRow &&
        oldItem?.deleted &&
        oldItem.parent instanceof XmlText &&
        !oldItem.parent._item?.deleted
      ) {
        const anchors: { id: ID; side: 'before' | 'after' }[] = [];
        for (let prev = item.left; prev; prev = prev.left) {
          if (wasText(prev)) anchors.push({ id: prev.lastId, side: 'after' });
        }
        for (let next = item.right; next; next = next.right) {
          if (wasText(next)) anchors.push({ id: next.id, side: 'before' });
        }
        if (anchors.length > 0) {
          const parent = oldItem.parent;
          const fresh = new XmlText();
          parent.insertEmbed(indexIn(parent, oldItem), fresh);
          const attrs = places.find(oldItem.id)?.rowAttributes ?? PLAIN_ROW;
          for (const [key, value] of attrs) {
            fresh.setAttribute(key, value as string);
          }
          markRedone(oldItem, fresh._item!.id);
          return { left: null, row: fresh, anchors };
        }
      }
      return null;
    };

    /** The next item at or beside this one that is there once the step is done. */
    const nextThere = (from: Item | null) => {
      let item = from;
      while (item && !isThere(item)) item = item.right;
      return item;
    };
    const nodeAt = (from: Item | null) => {
      let item = from;
      while (item && (!isThere(item) || textOf(item) !== null)) {
        item = item.left;
      }
      return item && isTextNode(item) ? item : null;
    };

    /**
     * Gives a copy the attributes of the old item. Yjs would add them after everything else, and a long text goes out
     * in several updates. The others can not show a row before they know what kind it is.
     */
    const bringValues = (from: Item, to: Item) => {
      if (!(from.content instanceof ContentType)) return;
      const { type } = to.content as ContentType;
      for (const [key, old] of from.content.type._map) {
        if (old.redone || !isDeleted(step.deletions, old.id)) continue;
        if (!type._map.has(key)) {
          const id = createID(doc.clientID, getState(doc.store, doc.clientID));
          const value = old.content.copy();
          const item = new Item(id, null, null, null, null, type, key, value);
          item.integrate(transaction, 0);
          keepContent(item);
        }
        markRedone(old, type._map.get(key)!.id);
      }
    };

    const put = (piece: Piece) => {
      const { item, letter, place, length, where } = piece;
      const spot = findSpot(piece);
      if (!spot) return false;
      const { row } = spot;
      let { left } = spot;
      const node = nodeAt(left);
      const next = nextThere(left ? left.right : row._start);
      /** Keeps the format of the text that follows. */
      const endNode = (last: Item) => {
        if (node && next && textOf(next) !== null) {
          insertBehind(
            doc,
            last,
            row,
            newNode(attributesOf(node)),
            transaction
          );
        }
      };
      if (textOf(item) === null) {
        const isNode = isTextNode(item);
        const content = isNode
          ? newNode(attributesOf(item))
          : item.content.copy();
        const copy = insertBehind(doc, left, row, content, transaction);
        markRedone(item, copy.id);
        bringValues(item, copy);
        if (isNode) endNode(copy);
        return true;
      }
      const { id: held, attributes } = where.node ?? { attributes: PLAIN_TEXT };
      const isLike = (one: Item | null) =>
        one !== null &&
        isTextNode(one) &&
        (compareIDs(one.id, held ? lastCopy(held) : null) ||
          hasSameAttributes(attributesOf(one), attributes));
      let before = left;
      while (before && !isThere(before)) before = before.left;
      const isInside =
        where.isInside &&
        [before, next].every((one) => one && textOf(one) !== null);
      const hasOwnNode = !isInside && !isLike(node) && !isLike(next);
      if (hasOwnNode) {
        left = insertBehind(doc, left, row, newNode(attributes), transaction);
      } else if (!isInside && !isLike(node)) {
        left = next;
      }
      const text = itemsIn(doc, letter, length, transaction)
        .map(textOf)
        .join('');
      const content = new ContentString(text);
      const copy = insertBehind(doc, left, row, content, transaction);
      const { id } = copy;
      if (hasOwnNode) endNode(copy);
      bringBack(doc, letter, length, id, transaction);
      if (
        'anchors' in spot &&
        spot.anchors &&
        waitingRows &&
        !waitingRows.some((one) => one.row === row)
      ) {
        waitingRows.push({ row, anchors: spot.anchors });
      }
      if (!compareIDs(place, letter)) {
        for (let i = 0; i < length; i++) {
          back.set(keyOf(idAt(place, i)), idAt(id, i));
        }
      }
      return true;
    };

    /**
     * Changes the format of a text node back, also when someone replaced that node since. Yjs would do it to the old
     * one, and only after the text has come back.
     */
    const formatNode = (value: Item) => {
      const { parent, parentSub, redone } = value;
      if (parentSub === null || redone || isOwn(value.id)) return;
      const node = parent instanceof YMap ? parent._item : null;
      if (!node || !isTextNode(node) || waiting.has(keyOf(node.id))) return;
      let held = getItem(doc.store, lastCopy(node.id));
      if (held.deleted) {
        const first = places.find(node.id)?.right;
        const now = first && findNow(first, null);
        const next = now && textNodeBefore(getItem(doc.store, now) as Item);
        if (!next) return;
        held = next;
      }
      if (!(held instanceof Item) || !isThere(held)) return;
      const type = (held.content as ContentType).type as YMap<unknown>;
      const current = type._map.get(parentSub);
      // Someone else changed it since.
      if (held === node && current && !isOwn(current.id)) return;
      type.set(parentSub, value.content.getContent()[0]);
      markRedone(value, type._map.get(parentSub)!.id);
    };
    iterateDeletedStructs(transaction, step.deletions, (item) => {
      if (item instanceof Item && item.deleted) formatNode(item);
    });

    const stuck = new Set<string>();
    const done = new Set<Piece>();
    for (const piece of pieces) {
      const rest = [piece];
      for (let one = rest.at(-1); one; one = rest.at(-1)) {
        if (done.has(one)) {
          rest.pop();
          continue;
        }
        const row = (one.item.parent as XmlText)._item;
        const { left } = one.where;
        const first =
          (row && waiting.get(keyOf(row.id))) ??
          (left && waiting.get(keyOf(left)));
        if (first && !rest.includes(first)) {
          rest.push(first);
          continue;
        }
        rest.pop();
        done.add(one);
        for (const key of keysOf(one)) waiting.delete(key);
        if (put(one) || textOf(one.item) === null) continue;
        for (let i = 0; i < one.length; i++) {
          stuck.add(keyOf(idAt(one.letter, i)));
        }
      }
    }
    return stuck;
  };
}
