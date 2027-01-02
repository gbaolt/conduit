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
  isLive,
  isTextNode,
  keyOf,
  PLAIN_TEXT,
  rowIn,
  rowOf,
  textNodeBefore,
  textOf,
} from './canvas-text-rows';
import type { Place, PlaceLog, RowMark } from './canvas-undo-places';
import {
  forgetPositions,
  keepContent,
  lastRedone,
  markRedone,
} from './canvas-yjs-internals';

/** One step of undo or redo. It deletes what is in `insertions` and brings back what is in `deletions`. */
export type UndoStep = Pick<
  UndoManager['undoStack'][number],
  'insertions' | 'deletions'
>;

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

/** What an attribute held, also after it was deleted. Null when Yjs has discarded it. */
function valueOf({ content }: Item): unknown {
  if (content instanceof ContentDeleted) return null;
  if (!(content instanceof ContentType)) return content.getContent()[0];
  if (!(content.type instanceof YMap)) return null;
  return new YMap(
    [...content.type._map].map(([key, item]) => [key, valueOf(item)])
  );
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

/**
 * Brings back what a step deleted, each piece behind what was in front of it when it went. The last one to go comes
 * back first, so what was in front of each one is there again. Yjs would go by the deleted items around it, and those
 * can have been there at another time. A row that someone else removed since comes back when nothing else can hold
 * what was in it. Returns the letters that have nowhere to go, and the rows that came back for the others.
 */
export function createPutBack(doc: Doc, index: MoveIndex, places: PlaceLog) {
  /** Whether Yjs still has what kind of row this was. */
  const canRaise = (row: Item) => {
    const type = rowIn(row)?._map.get('__type');
    return type !== undefined && valueOf(type) !== null;
  };

  return (
    step: UndoStep,
    letters: { letter: ID; place: ID }[],
    transaction: Transaction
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
    /** Rows that this step does not hold, and that come back for what was in them. */
    const raised = new Set<Item>();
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
      // What was behind a copy that arrived deleted can have moved on before.
      const wasLast = !where.right && !where.cameDeleted;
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
        const canSkip = isOthers && (isNextHere || wasLast);
        if (item === next || (!isOwn(item.id) && !canSkip)) break;
        // A text node goes with the letters behind it.
        isInNode = isTextNode(item);
        if (!isInNode) last = item;
      }
      return behindNear;
    };

    const isStillThere = ({ letter, length }: Piece) =>
      Array.from({ length }, (_, i) => index.placesOf(idAt(letter, i))).some(
        (found) => found?.places.some((id) => isLive(doc, id))
      );

    /**
     * In front of the letter that was behind a piece, when a row break is between its two neighbors now and the piece
     * started the row of that letter before someone joined that row with the one above.
     */
    const findHome = ({ place, where }: Piece) => {
      const before = where.left && findNow(where.left, null);
      const behind = where.right && findNow(where.right, null);
      if (!before || !behind) return null;
      const row = rowOf(doc, behind);
      if (!row || row === rowOf(doc, before)) return null;
      const followers = [behind, ...index.ancestorsOf(behind)];
      const isStart = index
        .ancestorsOf(place)
        .some((id) => places.startsRowOf(id, followers));
      if (!isStart) return null;
      return { left: getItemCleanStart(transaction, behind).left, row };
    };

    const findSpot = (piece: Piece) => {
      const { item, place, letter, where } = piece;
      const at = (left: Item | null, row: XmlText) => ({
        left: findPlace(left, row, piece),
        row,
      });
      /** Behind what was in front of the first of these places that still has something there, or in its row. */
      const findBehind = (spots: ID[]) => {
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
        return null;
      };
      if (textOf(item) === null) return findBehind([place]);
      const home = findHome(piece);
      if (home) return home;
      const spot = findBehind([place, ...index.originsOf(place), letter]);
      if (spot) return spot;
      let right: ID | null = null;
      for (let id = where.right; id && !right; ) {
        right = findNow(id, null);
        id = places.find(id)?.right ?? null;
      }
      if (!right) {
        // An earlier undo can have brought the text to a row that is gone by now. Where it was before that comes last,
        // since what is beside those places can have moved on. Text that is still there stays where it is.
        return isStillThere(piece)
          ? null
          : findBehind(index.ancestorsOf(place));
      }
      const { left, parent } = getItemCleanStart(transaction, right);
      return { left, row: parent as XmlText };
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
      if (raised.has(from)) {
        for (const [key, old] of from.content.type._map) {
          const value = valueOf(old);
          if (value !== null)
            (type as XmlText).setAttribute(key, value as string);
          const held = type._map.get(key);
          if (held && !old.redone) markRedone(old, held.id);
        }
        return;
      }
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

    /** Brings back the row that a piece was in, with the rows around it. */
    const raiseRow = ({ item, place }: Piece): boolean => {
      // A text node alone is no reason for a row.
      if (isTextNode(item)) return false;
      const row = rowOf(doc, place)?._item;
      if (!row) return false;
      const gone = lastRedone(doc, row);
      const where = places.find(gone.id);
      if (!gone.deleted || !where || !canRaise(gone)) return false;
      raised.add(gone);
      const { id } = gone;
      return put({ item: gone, letter: id, place: id, length: 1, where });
    };

    const put = (piece: Piece): boolean => {
      const { item, letter, place, length, where } = piece;
      let spot = findSpot(piece);
      if (!spot && !isStillThere(piece) && raiseRow(piece)) {
        spot = findSpot(piece);
      }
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
    return { stuck, raised };
  };
}
