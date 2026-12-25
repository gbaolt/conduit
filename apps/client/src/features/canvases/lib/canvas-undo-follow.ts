import {
  compareIDs,
  ContentDeleted,
  type ContentType,
  createDeleteSet,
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
  mergeDeleteSets,
  type Transaction,
  type UndoManager,
  XmlText,
} from 'yjs';

import type { MoveIndex } from './canvas-move-index';
import { type Move, toMoves, toStretches } from './canvas-move-log';
import {
  attributesOf,
  copyItems,
  deleteSetOf,
  hasSameAttributes,
  idAt,
  indexIn,
  insertText,
  isLive,
  isTextNode,
  itemsFrom,
  joinNewNodes,
  keyOf,
  nodeAttributesOf,
  offsetOf,
  PLAIN_TEXT,
  removeItem,
  rowIn,
  rowOf,
  type Stretch,
  textItems,
  textNodeBefore,
  textOf,
  tidyRows,
} from './canvas-text-rows';
import { addToClosed, keepContent, markRedone } from './canvas-yjs-internals';

type Ids = Transaction['deleteSet'];
/** One step of undo or redo. It deletes what is in `insertions` and brings back what is in `deletions`. */
type Step = UndoManager['undoStack'][number];

/** `left` and `right` are the nearest letters of the row that come back somewhere else. */
type Spared = Stretch & {
  attributes: [string, unknown][];
  left: ID | null;
  right: ID | null;
};

const idsOf = (letters: ID[]) => deleteSetOf(toStretches(letters));

/** The text that is there in a row, also in a list or a link inside it. */
const liveTextIn = (row: Item) =>
  [...textItems(rowIn(row)!)].filter(({ deleted }) => !deleted);

const isLiveNode = (item: Item) => !item.deleted && isTextNode(item);

/** The text node that a deleted letter was in, or null when Yjs can have discarded that one. */
const oldNodeOf = (letter: Item) => {
  let item = letter.left;
  while (item && !isTextNode(item)) {
    if (item.content instanceof ContentDeleted) return null;
    item = item.left;
  }
  return item;
};

/** `ids` without some of them. */
const without = (ids: Ids, some: Ids) => {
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

/**
 * Keeps undo and redo in step with text that moved. Yjs undoes by id, and a letter gets a new id each time its row is
 * split or joined. On its own it would leave a letter that someone else moved, or bring one back that is still there.
 */
export function createUndoFollower(doc: Doc, index: MoveIndex) {
  /** Row breaks of this client that got lost and that it made again. Undo has to take back both. */
  const remade: { row: ID; insertions: Ids; deletions: Ids }[] = [];
  /** The letters that the current undo brings back, and where each one was before. */
  let restoring: { letter: ID; places: { id: ID; wasLive: boolean }[] }[] = [];
  /** Text in rows that the current undo removes and that its step did not make, with the letters beside it. */
  let spared: Spared[] = [];

  const lettersIn = (ids: Ids, transaction: Transaction) => {
    const letters: ID[] = [];
    iterateDeletedStructs(transaction, ids, (struct) => {
      if (!(struct instanceof Item) || textOf(struct) === null) return;
      for (let i = 0; i < struct.length; i++) letters.push(idAt(struct.id, i));
    });
    return letters;
  };

  /** The letters that moved on from here. Yjs can have discarded what they said. */
  const movedIn = (ids: Ids) => {
    const letters: ID[] = [];
    for (const [client, stretches] of ids.clients) {
      for (const { clock, len } of stretches) {
        for (let at = clock; at < clock + len; at++) {
          const id = createID(client, at);
          if (index.linksFrom(id).length > 0) letters.push(id);
        }
      }
    }
    return letters;
  };

  /** Where undo and redo brought back what this step made. Yjs deletes it there. */
  const redoneIn = (ids: Ids, transaction: Transaction) => {
    const back: Stretch[] = [];
    iterateDeletedStructs(transaction, ids, (struct) => {
      if (!(struct instanceof Item) || !struct.redone) return;
      for (let i = 0; i < struct.length; ) {
        let id = idAt(struct.id, i);
        let length = struct.length - i;
        for (;;) {
          const item = getItem(doc.store, id);
          const offset = id.clock - item.id.clock;
          length = Math.min(length, item.length - offset);
          if (!(item instanceof Item) || !item.redone) break;
          id = idAt(item.redone, offset);
        }
        back.push({ from: id, length });
        i += length;
      }
    });
    return deleteSetOf(back);
  };

  /** The items that hold these letters and nothing else. */
  const itemsIn = (from: ID, length: number, transaction: Transaction) => {
    getItemCleanEnd(transaction, doc.store, idAt(from, length - 1));
    getItemCleanStart(transaction, from);
    const items: Item[] = [];
    for (let at = 0; at < length; at += items.at(-1)!.length) {
      items.push(getItem(doc.store, idAt(from, at)) as Item);
    }
    return items;
  };

  /** Tells Yjs that these letters came back as the ones at `to`. */
  const bringBack = (
    from: ID,
    length: number,
    to: ID,
    transaction: Transaction
  ) => {
    for (const item of itemsIn(from, length, transaction)) {
      markRedone(item, idAt(to, item.id.clock - from.clock));
    }
  };

  /** The row that this one is or comes back as. Yjs puts what else comes back into the same one. */
  const bringRow = (row: XmlText, place?: number) => {
    const item = row._item;
    if (!item?.deleted) return row;
    if (!item.redone) {
      const parent = item.parent as XmlText;
      const back = new XmlText();
      parent.insertEmbed(place ?? indexIn(parent, item), back);
      markRedone(item, back._item!.id);
    }
    const { content } = getItem(doc.store, item.redone!) as Item;
    return (content as ContentType).type as XmlText;
  };

  /** Where a letter is in the row that its own one comes back as. */
  const offsetInRow = (letter: ID, row: XmlText) => {
    if (rowOf(doc, letter) === row) return offsetOf(doc, letter);
    const { left } = getItem(doc.store, letter) as Item;
    for (let item = left; item; item = item.left) {
      if (!item.redone) continue;
      const last = idAt(item.redone, item.length - 1);
      if (rowOf(doc, last) === row) return offsetOf(doc, last) + 1;
    }
    return 0;
  };

  /** Types the letters again beside the places given, and tells Yjs that this is what became of them. */
  const typeAgain = (
    moves: { letter: ID; place: ID }[],
    step: Step,
    transaction: Transaction
  ) => {
    for (let start = 0; start < moves.length; ) {
      const { letter, place } = moves[start]!;
      let end = start + 1;
      while (
        end < moves.length &&
        compareIDs(moves[end]!.letter, idAt(letter, end - start)) &&
        compareIDs(moves[end]!.place, idAt(place, end - start))
      ) {
        end++;
      }
      const length = end - start;
      const text = itemsIn(letter, length, transaction).map(textOf).join('');
      const own = getItem(doc.store, place) as Item;
      const row = bringRow(rowOf(doc, place)!);
      let at = offsetInRow(place, row);
      if (!hasNode(own, step)) {
        // The node that held the letter, even if it is deleted.
        const node = textNodeBefore(own, true);
        row.insertEmbed(at, new YMap(node ? attributesOf(node) : PLAIN_TEXT));
        at++;
      }
      const back = createID(doc.clientID, getState(doc.store, doc.clientID));
      row.insert(at, text);
      bringBack(letter, length, back, transaction);
      start = end;
    }
  };

  /**
   * Types the letters again behind the letter that each one followed, in the row where that one is now. Letters that
   * go behind the same one keep their order.
   */
  const typeBehind = (
    letters: { letter: ID; left: ID }[],
    transaction: Transaction
  ) => {
    const runs: { from: ID; length: number; left: ID }[] = [];
    for (const { letter, left } of letters) {
      const last = runs.at(-1);
      if (
        last &&
        compareIDs(last.left, left) &&
        compareIDs(letter, idAt(last.from, last.length))
      ) {
        last.length++;
      } else {
        runs.push({ from: letter, length: 1, left });
      }
    }
    const isInFront = (a: ID, b: ID) => {
      const other = getItem(doc.store, b);
      let item: Item | null = getItem(doc.store, a) as Item;
      if (item === other) return a.clock < b.clock;
      while (item && item !== other) item = item.right;
      return item !== null;
    };
    // The last one first, so each goes in front of those behind it.
    runs.sort((a, b) => (isInFront(a.from, b.from) ? 1 : -1));
    for (const { from, length, left } of runs) {
      const text = itemsIn(from, length, transaction).map(textOf).join('');
      const node = oldNodeOf(getItem(doc.store, from) as Item);
      const back = insertText(
        rowOf(doc, left)!,
        offsetOf(doc, left) + 1,
        text,
        node
          ? attributesOf(node)
          : nodeAttributesOf(getItem(doc.store, left) as Item)
      );
      bringBack(from, length, back, transaction);
    }
  };

  /**
   * Whether two people put these rows after the same one without seeing each other's. Someone who saw the other row
   * would have put theirs in front of it or behind it on purpose.
   */
  const isCrossing = (a: Item, b: Item) =>
    a.id.client !== b.id.client &&
    compareIDs(a.origin, b.origin) &&
    compareIDs(a.rightOrigin, b.rightOrigin);

  /**
   * The clients whose rows crossed this one and are deleted by now. Such a row can be back as a new one, and Yjs keeps
   * no trace of that for anyone but its author.
   */
  const findCrossed = (row: Item) => {
    const clients = new Set<number>();
    const visit = (item: Item) => {
      if (item.deleted && isCrossing(item, row)) clients.add(item.id.client);
    };
    for (let item = row.left; item?.deleted; item = item.left) visit(item);
    for (let item = row.right; item; item = item.right) visit(item);
    return clients;
  };

  /**
   * Where a row that this client's Enter made comes back. When someone else's Enter crossed it, the blank row from the
   * end of the text belongs below the row that took the text along.
   */
  const placeOf = (row: Item) => {
    const parent = row.parent as XmlText;
    const start = rowIn(row)!._start;
    let at = indexIn(parent, row);
    // The row it was made below can be back further down, behind the deleted copies of both.
    let origin = row.origin && getItem(doc.store, row.origin);
    while (origin instanceof Item && origin.redone) {
      origin = getItem(doc.store, origin.redone);
    }
    if (origin instanceof Item && !origin.deleted && origin.parent === parent) {
      at = Math.max(at, indexIn(parent, origin) + 1);
    }
    // Not even a deleted item, so its Enter was behind the last letter.
    if (!start) {
      const crossed = findCrossed(row);
      for (let below = row.right; below; below = below.right) {
        if (below.deleted) continue;
        const holdsMoved =
          crossed.has(below.id.client) &&
          rowIn(below) !== null &&
          liveTextIn(below).some(({ id }) => index.isCopy(id));
        if (!holdsMoved) break;
        at += below.length;
      }
    } else if (
      itemsFrom(start).some(
        (item) => textOf(item) !== null && index.isCopy(item.id)
      )
    ) {
      for (let above = row.left; above; above = above.left) {
        if (above.deleted) continue;
        const isBlank = rowIn(above) !== null && liveTextIn(above).length === 0;
        if (!isBlank || !isCrossing(above, row)) break;
        at -= above.length;
      }
    } else {
      // This one goes behind all deleted rows, so someone else's row that was above it can be back below that place.
      const above: ID[] = [];
      for (let item = row.left; item?.deleted; item = item.left) {
        if (isCrossing(item, row)) above.push(item.id);
      }
      const isBack = ({ id }: Item) =>
        above.some((old) => old.client === id.client && old.clock < id.clock);
      for (let below = row.right; below; below = below.right) {
        if (below.deleted) continue;
        if (!isBack(below)) break;
        at += below.length;
      }
    }
    return at;
  };

  /** Whether someone else's Enter crossed the one that made this row, or a row of this client that it was made below. */
  const wasCrossed = (row: Item) => {
    const siblings = itemsFrom((row.parent as XmlText)._start);
    let one: Item | null = row;
    while (one && rowIn(one) && one.id.client === doc.clientID) {
      const own = one;
      if (siblings.some((other) => isCrossing(other, own))) return true;
      const above: unknown = one.origin && getItem(doc.store, one.origin);
      one = above instanceof Item ? above : null;
    }
    return false;
  };

  /**
   * Makes the row that a redo brings back as an Enter would, when someone else's Enter crossed it. Yjs would tie it to
   * its deleted copy, and then nobody could tell that the rows cross when both people redo.
   */
  const redoRows = (
    { insertions, deletions }: Step,
    transaction: Transaction
  ) => {
    const coming = new Map<unknown, Item[]>();
    iterateDeletedStructs(transaction, deletions, (struct) => {
      if (!(struct instanceof Item) || !struct.deleted || struct.redone) return;
      if (struct.parentSub !== null || isDeleted(insertions, struct.id)) return;
      if (!(struct.parent instanceof XmlText)) return;
      const siblings = coming.get(struct.parent) ?? [];
      coming.set(struct.parent, siblings);
      siblings.push(struct);
    });
    for (const [parent, items] of coming) {
      const [row] = items;
      // Yjs puts several rows back in the order they had. One by one, they would lose it.
      if (items.length > 1 || !row || (parent as XmlText)._item?.deleted) {
        continue;
      }
      if (wasCrossed(row)) bringRow(rowIn(row)!, placeOf(row));
    }
  };

  /** Whether an item is there once this step is done. */
  const willBeThere = (item: Item, { insertions, deletions }: Step) =>
    !isDeleted(insertions, item.id) &&
    (!item.deleted || isDeleted(deletions, item.id));

  /** Whether there is a text node in front of this letter once this step is done. */
  const hasNode = (letter: Item, step: Step) => {
    let item = letter.left;
    while (item && (textOf(item) !== null || !willBeThere(item, step))) {
      item = item.left;
    }
    return item !== null && isTextNode(item);
  };

  /** The rows with text that this step brings back, the last one first. */
  const rowsIn = (
    { insertions, deletions }: Step,
    transaction: Transaction
  ) => {
    const rows: { row: XmlText; first: ID }[] = [];
    iterateDeletedStructs(transaction, deletions, (struct) => {
      if (!(struct instanceof Item) || !struct.deleted) return;
      if (isDeleted(insertions, struct.id)) return;
      const { type } = struct.content as Partial<ContentType>;
      if (!(type instanceof XmlText) || !type._start) return;
      rows.push({ row: type, first: type._start.id });
    });
    return rows
      .sort((a, b) => index.compareRows(b.first, a.first))
      .map(({ row }) => row);
  };

  /**
   * Makes a row break again that this step brings back, when someone else joined the row since. Yjs would put the row
   * where it was, which can be above the letter before the break, and leave out letters whose text it has discarded.
   * Returns the letters that the new row replaces. They are in one row with the letter before the break, if there is
   * one. Otherwise someone else's break is between the two.
   */
  const breakAgain = (row: XmlText, step: Step, transaction: Transaction) => {
    const moved: { letter: ID; live: ID }[] = [];
    for (const item of itemsFrom(row._start)) {
      if (!item.deleted) continue;
      for (let i = 0; i < item.length; i++) {
        const letter = idAt(item.id, i);
        if (index.linksFrom(letter).length === 0) continue;
        const live = index
          .placesOf(letter)
          ?.places.find((id) => isLive(doc, id));
        if (live) moved.push({ letter, live });
      }
    }
    if (moved.every(({ live }) => isDeleted(step.insertions, live))) return [];
    const first = moved[0]!.letter;
    const ids = idsOf(moved.map(({ live }) => live));
    let before: ID | null = null;
    for (const id of [first, ...index.originsOf(first)]) {
      before ??=
        index.findBefore(id, (one) => isDeleted(ids, one))?.keep ?? null;
    }
    // Without a letter before it, the break was at the start of the row that the text is in now. Text that undo brought
    // back has its own row already.
    const { live } = moved[0]!;
    if (index.originsOf(live).some((id) => compareIDs(id, first))) {
      before ??= live;
    }
    const above = before && rowOf(doc, before);
    if (!above?._item || above.parent !== row.parent) return [];
    const joined = moved.filter(({ live }) => rowOf(doc, live) === above);
    if (joined.length === 0) return [];

    const below = new XmlText();
    (above.parent as XmlText).insertEmbed(
      indexIn(above.parent as XmlText, above._item) + 1,
      below
    );
    // Yjs puts what else was in the row into the new one.
    markRedone(row._item!, below._item!.id);
    let last: Item | null = null;
    for (const { from, to: live, length } of toMoves(
      joined.map(({ letter, live }) => [letter, live])
    )) {
      const node = textNodeBefore(getItem(doc.store, live) as Item);
      if (node !== last || !last) {
        const attributes = node ? attributesOf(node) : PLAIN_TEXT;
        if (!last || !hasSameAttributes(attributesOf(last), attributes)) {
          below.insertEmbed(below.length, new YMap(attributes));
        }
        last = node;
      }
      const text = itemsIn(live, length, transaction).map(textOf).join('');
      const back = createID(doc.clientID, getState(doc.store, doc.clientID));
      below.insert(below.length, text);
      bringBack(from, length, back, transaction);
    }
    for (const { letter, live } of joined) {
      restoring.push({ letter, places: [{ id: live, wasLive: true }] });
    }
    return joined.map(({ live }) => live);
  };

  /** Whether the row of this letter is there once this step is done. It takes the letters in it along. */
  const canHold = (id: ID, step: Step) => {
    const isGone = (item: Item) =>
      isDeleted(step.insertions, item.id) ||
      (item.deleted && !isDeleted(step.deletions, item.id));
    for (let row = rowOf(doc, id); row; ) {
      const item = row._item;
      if (!item) return true;
      if (isGone(item)) return false;
      row = item.parent instanceof XmlText ? item.parent : null;
    }
    return false;
  };

  /**
   * Adds to a step where the letters that it takes back are now, and makes the row breaks again that it brings back.
   * Returns the letters that came back with those breaks.
   */
  const includeMoved = (step: Step, transaction: Transaction) => {
    for (const { row, insertions, deletions } of remade) {
      if (!isDeleted(step.insertions, row)) continue;
      step.insertions = mergeDeleteSets([step.insertions, insertions]);
      step.deletions = mergeDeleteSets([step.deletions, deletions]);
    }

    restoring = [];
    spared = [];
    const typed: ID[] = [];
    for (const letter of movedIn(step.insertions)) {
      if (index.isCopy(letter)) continue;
      const trail = index.placesOf(letter)?.trail ?? [];
      for (const id of trail) if (isLive(doc, id)) typed.push(id);
    }
    for (const row of rowsIn(step, transaction)) {
      for (const id of breakAgain(row, step, transaction)) typed.push(id);
    }
    // Without these, text that this step moves back would count as text that someone else moved. The breaks above go by
    // where the text is now, so they come first.
    step.insertions = mergeDeleteSets([
      step.insertions,
      redoneIn(step.insertions, transaction),
    ]);
    // The rest of a row goes to the last one that took letters out of it.
    restoring.reverse();
    const isBack = new Set(restoring.map(({ letter }) => keyOf(letter)));
    if (typed.length > 0) {
      step.insertions = mergeDeleteSets([step.insertions, idsOf(typed)]);
    }
    return isBack;
  };

  /**
   * Where a letter goes that this step brings back, and every place it was at. `'gone'` when it stays away, because
   * it is still somewhere, comes back as another letter, or someone else deleted it. Null when nothing can tell.
   */
  const findReturn = (letter: ID, step: Step) => {
    const isOwn = (id: ID) => isDeleted(step.insertions, id);
    const comesBack = (id: ID) => isDeleted(step.deletions, id) && !isOwn(id);
    const found = index.placesOf(letter);
    if (!found) return null;
    const { trail, places } = found;
    const isElsewhere = trail.some(
      (id) => isLive(doc, id) && !isOwn(id) && canHold(id, step)
    );
    // Someone else deleted the copy that this step made.
    const wasErased = trail.some(
      (id) => isOwn(id) && index.isErased(id) && !isDeleted(step.deletions, id)
    );
    if (isElsewhere || wasErased) return 'gone';
    // This client moved the text on from here itself, to the place that this step takes back. Someone else's copy
    // that a repair replaced still counts, since their row break has to stay.
    const hasLeft = (id: ID) =>
      id.client === doc.clientID &&
      !comesBack(id) &&
      index.linksFrom(id).some((to) => isOwn(to) && isLive(doc, to));
    const others = trail.filter(
      (id) => !isOwn(id) && canHold(id, step) && !hasLeft(id)
    );
    const place = others
      .filter(
        (id) =>
          !index
            .linksFrom(id)
            .some((to) => others.some((one) => compareIDs(one, to)))
      )
      .reduce<ID>(
        (last, id) => (index.compareRows(id, last) > 0 ? id : last),
        letter
      );
    if (
      !compareIDs(place, letter) &&
      comesBack(place) &&
      textOf(getItem(doc.store, place) as Item)
    ) {
      return 'gone';
    }
    return { letter, place, places };
  };

  /** Leaves these letters out of what a step brings back. */
  const leaveOut = (gone: ID[], step: Step) => {
    const staying = new Set(restoring.map(({ letter }) => rowOf(doc, letter)));
    // A row whose text is all somewhere else would come back blank.
    for (const row of new Set(gone.map((letter) => rowOf(doc, letter)))) {
      if (row?._item && !staying.has(row)) gone.push(row._item.id);
    }
    step.deletions = without(step.deletions, idsOf(gone));
  };

  /**
   * The letters that come back where they were and have no text node or no row to hold them. Those `behind` follow a
   * letter that has left the row since, and `bare` are the others. The `stuck` ones have nowhere to go.
   */
  const findUnheld = (
    step: Step,
    moves: { letter: ID }[],
    isBack: Set<string>
  ) => {
    const isOwn = (id: ID) => isDeleted(step.insertions, id);
    const bare: { letter: ID; place: ID }[] = [];
    const isMoving = new Set(moves.map(({ letter }) => keyOf(letter)));
    const known = new Map<Item, boolean>();
    /** Where the letter in front of this one went, if it left the row that this one comes back to. */
    const findLeft = (letter: ID) => {
      const keep = index.findBefore(letter, isOwn)?.keep;
      if (!keep || rowOf(doc, keep) === rowOf(doc, letter)) return null;
      return canHold(keep, step) ? keep : null;
    };
    const behind: { letter: ID; left: ID }[] = [];
    const stuck: typeof restoring = [];
    let last: { letter: ID; left: ID | null } | null = null;
    for (const one of restoring) {
      const { letter, places } = one;
      if (isMoving.has(keyOf(letter)) || isBack.has(keyOf(letter))) continue;
      const follows: boolean =
        last !== null && compareIDs(idAt(last.letter, 1), letter);
      const left: ID | null = follows ? last!.left : findLeft(letter);
      last = { letter, left };
      if (left) {
        behind.push({ letter, left });
        continue;
      }
      // The row of the letter can be gone, when someone else undid their break or joined it to another one.
      if (!canHold(letter, step)) {
        const isTaken = places.some(({ id, wasLive }) => wasLive && isOwn(id));
        if (isTaken) stuck.push(one);
        continue;
      }
      const item = getItem(doc.store, letter) as Item;
      if (!known.has(item)) known.set(item, hasNode(item, step));
      if (!known.get(item)) bare.push({ letter, place: letter });
    }
    return { bare, behind, stuck };
  };

  /**
   * Keeps what a step did not make in the rows and text nodes that it takes back. Yjs deletes a row with all that is in
   * it, and the others would take that for text that this person meant to delete. The text goes along with the letters
   * beside it that come back in another row. Without such a letter the row stays. The `stuck` letters count as such text.
   */
  const spareRest = (
    step: Step,
    stuck: typeof restoring,
    transaction: Transaction
  ) => {
    const staying: Stretch[] = stuck.flatMap(({ places }) =>
      places
        .filter(({ wasLive }) => wasLive)
        .map(({ id }) => ({ from: id, length: 1 }))
    );
    const isStuck = deleteSetOf(staying);
    const comingBack = new Map<string, ID>();
    for (const { letter, places } of restoring) {
      for (const { id, wasLive } of places) {
        if (wasLive && !isDeleted(isStuck, id)) {
          comingBack.set(keyOf(id), letter);
        }
      }
    }
    const isOwn = (id: ID) =>
      isDeleted(step.insertions, id) && !isDeleted(isStuck, id);
    /** Yjs would also take the attributes of a row or a text node back. */
    const stay = (item: Item) => {
      const values = (item.content as ContentType).type._map.values();
      for (const { id, length } of [item, ...values]) {
        staying.push({ from: id, length });
      }
    };
    const rows = new Set<XmlText>();
    iterateDeletedStructs(transaction, step.insertions, (struct) => {
      if (!(struct instanceof Item) || struct.deleted) return;
      const row = isTextNode(struct) ? struct.parent : rowIn(struct);
      if (row instanceof XmlText) rows.add(row);
    });
    const leaving: ID[] = [];
    for (const row of rows) {
      const rest = new Set<Item>();
      const text: Spared[] = [];
      const back: ID[] = [];
      let left: ID | null = null;
      for (const item of itemsFrom(row._start)) {
        if (item.deleted || isTextNode(item)) continue;
        if (textOf(item) === null) {
          if (!isOwn(item.id)) rest.add(item);
          continue;
        }
        let run: Spared | null = null;
        for (let i = 0; i < item.length; i++) {
          const id = idAt(item.id, i);
          const letter = comingBack.get(keyOf(id));
          if (letter) {
            for (const one of text) one.right ??= letter;
            left = letter;
            back.push(id);
          }
          if (letter || isOwn(id)) {
            run = null;
          } else if (run) {
            run.length++;
          } else {
            const attributes = nodeAttributesOf(item);
            run = { from: id, length: 1, attributes, left, right: null };
            text.push(run);
            rest.add(item);
          }
        }
      }
      if (rest.size === 0) continue;
      const isGoing = row._item !== null && isOwn(row._item.id);
      if (isGoing && left && [...rest].every((item) => textOf(item) !== null)) {
        spared.push(...text);
        continue;
      }
      if (isGoing) leaving.push(...back);
      for (const item of rest) {
        // Text whose node goes away joins the one in front, if there is one.
        if (textOf(item) === null || hasNode(item, step)) continue;
        const node = textNodeBefore(item);
        if (node) stay(node);
      }
      for (let at = row._item; at && isOwn(at.id); ) {
        stay(at);
        at = (at.parent as XmlText)._item;
      }
    }
    if (staying.length > 0) {
      step.insertions = mergeDeleteSets([
        without(step.insertions, deleteSetOf(staying)),
        idsOf(leaving),
      ]);
    }
  };

  /** Puts the text that `spareRest` found beside the letters that came back. Returns where each letter went. */
  const bringSpared = (own: number, transaction: Transaction) => {
    const links: [ID, ID][] = [];
    /** The end of the text that went behind a letter, so what follows goes behind that. */
    const ends = new Map<string, ID>();
    for (const { from, length, attributes, left, right } of spared) {
      const beside = (left ?? right)!;
      const back = ends.get(keyOf(beside)) ?? redoneAs(beside, own);
      const row = back && rowOf(doc, back);
      if (!row) continue;
      const text = itemsIn(from, length, transaction).map(textOf).join('');
      const isBehind = left !== null || ends.has(keyOf(beside));
      const to = insertText(
        row,
        offsetOf(doc, back) + (isBehind ? 1 : 0),
        text,
        attributes
      );
      ends.set(keyOf(beside), idAt(to, length - 1));
      for (let i = 0; i < length; i++) {
        links.push([idAt(from, i), idAt(to, i)]);
      }
    }
    return links;
  };

  /** Makes a step fit where its letters are now, and types those that Yjs would put in the wrong place. */
  const follow = (step: Step, isRedo: boolean, transaction: Transaction) => {
    const isBack = includeMoved(step, transaction);
    const gone: ID[] = [];
    const coming: { letter: ID; place: ID; places: ID[] }[] = [];
    for (const letter of lettersIn(step.deletions, transaction)) {
      if (isDeleted(step.insertions, letter) || isBack.has(keyOf(letter))) {
        continue;
      }
      const found = findReturn(letter, step);
      if (found === 'gone') gone.push(letter);
      else if (found) coming.push(found);
    }
    const moves: { letter: ID; place: ID }[] = [];
    const isComing = new Set(coming.map(({ letter }) => keyOf(letter)));
    for (const { letter, place, places } of coming) {
      // The step can hold a letter twice, when a repair moved it between two of the edits that it takes back.
      if (index.originsOf(letter).some((id) => isComing.has(keyOf(id)))) {
        gone.push(letter);
        continue;
      }
      if (!compareIDs(place, letter)) moves.push({ letter, place });
      restoring.push({
        letter,
        places: places.map((id) => ({ id, wasLive: isLive(doc, id) })),
      });
    }
    if (gone.length > 0) leaveOut(gone, step);
    const { bare, behind, stuck } = findUnheld(step, moves, isBack);
    if (stuck.length > 0) {
      const isStuck = new Set(stuck);
      restoring = restoring.filter((one) => !isStuck.has(one));
      leaveOut(
        stuck.map(({ letter }) => letter),
        step
      );
    }
    if (isRedo) redoRows(step, transaction);
    typeAgain([...moves, ...bare], step, transaction);
    typeBehind(behind, transaction);
    spareRest(step, stuck, transaction);
  };

  /**
   * A row that comes back takes along what follows its text where that was in the meantime. Someone else can have
   * put letters there, and a row break takes all that follows it.
   */
  const bringRest = (own: number, transaction: Transaction) => {
    const left = new Map<XmlText, { ids: Set<Item>; to: XmlText }>();
    for (const { letter, places } of restoring) {
      const back = redoneAs(letter, own);
      const to = back && rowOf(doc, back);
      if (!to?._item || to._item.id.client !== doc.clientID) continue;
      if (to._item.id.clock < own) continue;
      for (const { id, wasLive } of places) {
        const row = rowOf(doc, id);
        if (!wasLive || !row || row._item?.deleted !== false) continue;
        const ids = left.get(row)?.ids ?? new Set();
        left.set(row, { ids: ids.add(getItem(doc.store, id) as Item), to });
      }
    }
    const links: [ID, ID][] = [];
    for (const [row, { ids, to }] of left) {
      let node: Item | null = null;
      let rest: Item[] = [];
      for (const item of itemsFrom(row._start)) {
        if (ids.has(item)) rest = [];
        else if (!item.deleted) rest.push(item);
        if (rest.length === 0 && isTextNode(item)) node = item;
      }
      if (rest.length === 0) continue;
      if (textOf(rest[0]!) !== null) {
        const attributes = node ? attributesOf(node) : PLAIN_TEXT;
        const end = itemsFrom(to._start).reverse().find(isLiveNode);
        // The binding can not hold two text nodes side by side that Lexical would join.
        if (!end || !hasSameAttributes(attributesOf(end), attributes)) {
          to.insertEmbed(to.length, new YMap(attributes));
        }
      }
      for (const link of copyItems(rest, to, doc)) links.push(link);
      for (const item of rest) removeItem(item, transaction);
    }
    return links;
  };

  /** What this undo made of a letter, or null if it did not bring it back. */
  const redoneAs = (letter: ID, own: number) => {
    const { id, redone } = getItem(doc.store, letter) as Item;
    if (!redone || redone.clock < own) return null;
    return idAt(redone, letter.clock - id.clock);
  };

  /** Whether Yjs can bring an item back in this step. It needs the row or the text node that the item is in. */
  const canReturn = (item: Item, { deletions }: Step) => {
    let at = (item.parent as XmlText)._item;
    while (at?.deleted) {
      if (at.redone) at = getItem(doc.store, at.redone) as Item;
      else if (isDeleted(deletions, at.id)) at = (at.parent as XmlText)._item;
      else return false;
    }
    return true;
  };

  /** Whether Yjs finds something to do in this step. If not, it goes on to the one before. */
  const doesSomething = (step: Step, transaction: Transaction) => {
    let does = false;
    iterateDeletedStructs(transaction, step.insertions, (struct) => {
      let item: Item | null = struct instanceof Item ? struct : null;
      while (item?.redone) {
        const next = getItem(doc.store, item.redone);
        item = next instanceof Item ? next : null;
      }
      if (item && !item.deleted) does = true;
    });
    iterateDeletedStructs(transaction, step.deletions, (struct) => {
      if (!(struct instanceof Item)) return;
      if (isDeleted(step.insertions, struct.id)) return;
      if (canReturn(struct, step)) does = true;
    });
    return does;
  };

  return {
    /** Runs `split`, which makes a lost break of this client again. `row` is the one that the break had made. */
    remake<T>(row: ID, transaction: Transaction, split: () => T) {
      const { clients } = transaction.deleteSet;
      const clock = getState(doc.store, doc.clientID);
      const before = new Map([...clients].map(([id, all]) => [id, all.length]));
      const result = split();
      const insertions = createDeleteSet();
      const len = getState(doc.store, doc.clientID) - clock;
      insertions.clients.set(doc.clientID, [{ clock, len }]);
      const deletions = createDeleteSet();
      for (const [client, all] of clients) {
        const added = all.slice(before.get(client) ?? 0);
        if (added.length > 0) deletions.clients.set(client, added);
      }
      const sorted = mergeDeleteSets([deletions]);
      // Yjs would discard the text, and undo has to bring it back.
      iterateDeletedStructs(transaction, sorted, (struct) => {
        if (struct instanceof Item) keepContent(struct);
      });
      remade.push({ row, insertions, deletions: sorted });
      return result;
    },

    /** Call it at the start of a transaction of an undo manager, before that changes anything. */
    prepare(undoManager: UndoManager, transaction: Transaction) {
      const steps = undoManager.undoing
        ? undoManager.undoStack
        : undoManager.redoStack;
      for (const step of [...steps].reverse()) {
        follow(step, undoManager.redoing, transaction);
        if (doesSomething(step, transaction)) return;
      }
    },

    /** Call it when that transaction is done. Returns where the letters went that came back. */
    finishUndo(transaction: Transaction): Move[] {
      const own = transaction.beforeState.get(doc.clientID) ?? 0;
      const moved: [ID, ID][] = [];
      const restored: [ID, ID][] = [];
      for (const { letter, places } of restoring) {
        const back = redoneAs(letter, own);
        if (!back) continue;
        for (const { id, wasLive } of places) {
          (wasLive ? moved : restored).push([id, back]);
        }
      }
      moved.push(
        ...addToClosed(doc, transaction, () => [
          ...bringRest(own, transaction),
          ...bringSpared(own, transaction),
        ])
      );
      restoring = [];
      spared = [];
      tidyRows(transaction);
      joinNewNodes(transaction);
      // Yjs sorted these before, and looks them up by halves.
      for (const stretches of transaction.deleteSet.clients.values()) {
        stretches.sort((a, b) => a.clock - b.clock);
      }
      return [...toMoves(moved), ...toMoves(restored, 'restored')];
    },
  };
}
