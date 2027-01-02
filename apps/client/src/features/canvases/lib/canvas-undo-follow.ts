import {
  compareIDs,
  type ContentType,
  createDeleteSet,
  createID,
  type Doc,
  getItem,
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

import { cutsOf, readCutsIn } from './canvas-cut-log';
import type { MoveIndex } from './canvas-move-index';
import {
  type Move,
  toMoves,
  toStretches,
  type UndoNote,
} from './canvas-move-log';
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
  removeIfEmpty,
  removeItem,
  rowIn,
  rowOf,
  type Stretch,
  stretchesOf,
  textItems,
  textNodeBefore,
  textOf,
  tidyRows,
  without,
} from './canvas-text-rows';
import type { PlaceLog } from './canvas-undo-places';
import {
  bringBack,
  createPutBack,
  itemsIn,
  type UndoStep as Step,
} from './canvas-undo-put-back';
import {
  addToClosed,
  keepContent,
  keepUndoSteps,
  lastRedone,
  markRedone,
} from './canvas-yjs-internals';

type Ids = Transaction['deleteSet'];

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

/**
 * Keeps undo and redo in step with text that moved. Yjs undoes by id, and a letter gets a new id each time its row is
 * split or joined. On its own it would leave a letter that someone else moved, or bring one back that is still there.
 */
export function createUndoFollower(
  doc: Doc,
  index: MoveIndex,
  places: PlaceLog
) {
  /** Row breaks of this client that got lost and that it made again. Undo has to take back both. */
  const remade: { row: ID; insertions: Ids; deletions: Ids }[] = [];
  /** The letters that the current undo brings back, and where each one was before. */
  let restoring: { letter: ID; places: { id: ID; wasLive: boolean }[] }[] = [];
  /** Text in rows that the current undo removes and that its step did not make, with the letters beside it. */
  let spared: Spared[] = [];
  /** The ones that undid something. Before that they have nothing to redo. */
  const managers = new WeakSet<UndoManager>();
  /** Deleted rows that the current undo can bring back. */
  let returning: Item[] = [];
  /** What its author took back after someone else had deleted it. */
  let unmade = createDeleteSet();
  /** What this client took back that way, with everything that the same step had made. */
  const ownUnmade: { ids: Ids; step: Ids }[] = [];
  let notes: UndoNote[] = [];
  /** Rows that an undo left away together with their text, because someone else's cut of the text stood. */
  let heldRows = createDeleteSet();
  /** Whether the last undo was too long to follow. Then Yjs brought some of its text back, and nothing links the two. */
  let wasTooLong = false;
  const putBack = createPutBack(doc, index, places);

  const lettersIn = (ids: Ids, transaction: Transaction) => {
    const letters: ID[] = [];
    iterateDeletedStructs(transaction, ids, (struct) => {
      if (!(struct instanceof Item) || textOf(struct) === null) return;
      for (let i = 0; i < struct.length; i++) letters.push(idAt(struct.id, i));
    });
    return letters;
  };

  /** These letters, with the rows around them that an undo left away. */
  const withRows = (letters: Stretch[]) => {
    const all = [...letters];
    for (const first of new Set(letters.map(({ from }) => rowOf(doc, from)))) {
      for (let row = first?._item; row && isDeleted(heldRows, row.id); ) {
        const { type } = row.content as ContentType;
        for (const { id, length } of [row, ...type._map.values()]) {
          all.push({ from: id, length });
        }
        row = (row.parent as XmlText)._item;
      }
    }
    return deleteSetOf(all);
  };

  /**
   * Makes the letters go with the cuts of a step. What it cuts again goes wherever it is now. What it no longer cuts
   * comes back, also when the step itself deleted nothing because someone else had cut it too.
   */
  const followCuts = (step: Step, transaction: Transaction) => {
    const again = index
      .runsOf(readCutsIn(without(step.deletions, step.insertions), transaction))
      .flatMap(({ live, length }) =>
        live.map((from): Stretch => ({ from, length }))
      );
    const isIn = (ids: Ids) => (id: ID) => isDeleted(ids, id);
    const back = index
      .runsOf(
        stretchesOf(
          without(
            deleteSetOf(readCutsIn(step.insertions, transaction)),
            mergeDeleteSets([step.insertions, step.deletions])
          )
        )
      )
      .filter(
        ({ copies, live }) =>
          live.length === 0 && !copies.some(isIn(step.deletions))
      );
    if (again.length > 0) {
      step.insertions = mergeDeleteSets([step.insertions, deleteSetOf(again)]);
    }
    if (back.length > 0) {
      step.deletions = mergeDeleteSets([step.deletions, withRows(back)]);
    }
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

  /** What a letter became by the edits of this person, and by anyone who brought it back after it was gone. */
  const sameAs = (letter: ID) => {
    const same = [letter];
    for (const id of same) {
      const back = index
        .linksFrom(id)
        .filter((to) => to.client === doc.clientID || index.isRestored(to));
      for (const to of [...back, ...index.returnsOf(id)]) {
        if (!same.some((one) => compareIDs(one, to))) same.push(to);
      }
    }
    return same;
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

  /** Where a letter came back last, or the letter itself. */
  const nowAt = (letter: ID) => {
    let id = letter;
    for (;;) {
      const { id: start, redone } = getItem(doc.store, id) as Item;
      if (!redone) return id;
      id = idAt(redone, id.clock - start.clock);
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
      if (!(struct instanceof Item) || !struct.deleted || struct.redone) return;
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
    // Without a letter before it, the break was at the start of the row that the text is in now.
    const { live } = moved[0]!;
    if (index.ancestorsOf(live).some((id) => compareIDs(id, first))) {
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
      const text = itemsIn(doc, live, length, transaction).map(textOf).join('');
      const back = createID(doc.clientID, getState(doc.store, doc.clientID));
      below.insert(below.length, text);
      bringBack(doc, from, length, back, transaction);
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

  /** The row of a letter, or the one that undo made for it since. */
  const rowNow = (id: ID) => {
    let item = rowOf(doc, id)?._item;
    while (item?.redone) item = getItem(doc.store, item.redone) as Item;
    return item;
  };

  /**
   * Whether `back` is where undo put this person's copy `letter` in a row that someone else had moved it to. The row
   * that this person took `letter` from does not count.
   */
  const isBackInTheirs = (letter: ID, back: ID) => {
    const row = rowNow(back);
    if (!index.isRestored(back) || row === rowNow(letter)) return false;
    const before = index.ancestorsOf(letter);
    return index
      .ancestorsOf(back)
      .some(
        (id) =>
          id.client !== doc.clientID &&
          rowNow(id) === row &&
          !before.some((one) => compareIDs(one, id))
      );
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
    const staying: ID[] = [];
    // `canHold` must see rows that this step also removes through a `redone` link.
    const redone = redoneIn(step.insertions, transaction);
    const stepWithRedone = {
      ...step,
      insertions: mergeDeleteSets([step.insertions, redone]),
    };
    for (const letter of movedIn(step.insertions)) {
      const isMoved = index.isCopy(letter);
      // Text that this step only moved stays with someone else who moved it on.
      const trail = isMoved
        ? sameAs(letter)
        : (index.placesOf(letter)?.trail ?? []);
      for (const id of trail) {
        if (!isLive(doc, id)) continue;
        const isTheirs =
          isMoved && isBackInTheirs(letter, id) && canHold(id, stepWithRedone);
        // Yjs would go from the letter to where it is back.
        if (isTheirs) staying.push(letter, id);
        else typed.push(id);
      }
    }
    for (const row of rowsIn(step, transaction)) {
      for (const id of breakAgain(row, step, transaction)) typed.push(id);
    }
    // Without these, text that this step moves back would count as text that someone else moved. The breaks above go by
    // where the text is now, so they come first. `breakAgain` can make new `redone` links, so collect them again here.
    step.insertions = without(
      mergeDeleteSets([
        step.insertions,
        redoneIn(step.insertions, transaction),
      ]),
      idsOf(staying)
    );
    // The rest of a row goes to the last one that took letters out of it.
    restoring.reverse();
    const isBack = new Set(restoring.map(({ letter }) => keyOf(letter)));
    if (typed.length > 0) {
      step.insertions = mergeDeleteSets([step.insertions, idsOf(typed)]);
    }
    return isBack;
  };

  /**
   * The latest row among `ids` and `letter`. Starts from `letter`, so it can return `letter` even when `ids` is not
   * empty.
   */
  const lastOf = (ids: ID[], letter: ID) =>
    ids.reduce<ID>(
      (last, id) => (index.compareRows(id, last) > 0 ? id : last),
      letter
    );

  const wasSeen = (id: ID) => places.find(id)?.cameDeleted === false;

  const isEmptyRow = (id: ID) => rowOf(doc, id)?.length === 0;

  /** Which of these ends tells where the letter goes. */
  const choosePlace = (letter: ID, ends: ID[], isMoving: boolean) => {
    const last = lastOf(ends, letter);
    if (wasSeen(last)) return last;
    // To move live text back, use the original's neighbors.
    if (isMoving) return letter;
    // Nothing tells what was beside a copy that arrived deleted. An older copy in the same row still knows.
    const older = [letter, ...ends].filter(
      (id) => wasSeen(id) && rowOf(doc, id) === rowOf(doc, last)
    );
    if (older.length > 0) return lastOf(older.slice(1), older[0]!);
    // Two people who split at the same letter each made a row for it. The blank one of someone else can be behind
    // text that followed the letter.
    const beside = ends.filter((id) => wasSeen(id) && !isEmptyRow(id));
    return isEmptyRow(last) && beside.length > 0
      ? lastOf(beside, letter)
      : last;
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
    const { trail } = found;
    const isElsewhere = trail.some(
      (id) => isLive(doc, id) && !isOwn(id) && canHold(id, step)
    );
    // Someone else deleted the copy that this step made, or a copy it was restored to.
    const wasErased = trail.some((id) => {
      if (!isOwn(id) || isDeleted(step.deletions, id)) return false;
      // A cut marks the old copy even after its author restores it. Only the ends still count.
      const ends = index.placesOf(id)?.places ?? [];
      return (
        ends.length > 0 &&
        ends.every(
          (end) => index.isErased(end, isOwn) && !isDeleted(step.deletions, end)
        )
      );
    });
    if (isElsewhere || wasErased) return 'gone';
    // Sibling copies that a repair deleted when this letter was erased must be marked restored too,
    // or the next repair will see them as erased leaves and delete the text undo just brought back.
    // Several paths can lead here when more than two people split the row, and each one has its own copies.
    const allPlaces = [...found.places];
    const allTrail = [...trail];
    if (index.isErased(letter)) {
      const siblings = index
        .originsOf(letter)
        .flatMap((origin) => index.placesOf(origin)?.places ?? []);
      for (const id of siblings) {
        if (isLive(doc, id)) continue;
        if (!allPlaces.some((one) => compareIDs(one, id))) allPlaces.push(id);
        if (!allTrail.some((one) => compareIDs(one, id))) allTrail.push(id);
      }
    }
    // This client moved the text on from here itself, to the place that this step takes back. Someone else's copy
    // that a repair replaced still counts, since their row break has to stay.
    const hasLeft = (id: ID) => {
      if (id.client !== doc.clientID || comesBack(id)) return false;
      const { trail } = index.placesOf(id) ?? { trail: [] };
      return (
        trail.every(({ client }) => client === doc.clientID) &&
        trail.some((to) => isOwn(to) && isLive(doc, to))
      );
    };
    const movedInRow = (id: ID) =>
      index
        .linksFrom(id)
        .some((to) => isOwn(to) && rowOf(doc, id) === rowOf(doc, to));
    const others = allTrail.filter(
      (id) => !isOwn(id) && canHold(id, step) && !hasLeft(id) && !movedInRow(id)
    );
    // The way there can lead through a row that is gone by now.
    const hasMovedOn = (id: ID) =>
      index
        .placesOf(id)
        ?.trail.slice(1)
        .some((to) => others.some((one) => compareIDs(one, to)));
    const ends = others.filter((id) => !hasMovedOn(id));
    const place = choosePlace(
      letter,
      ends,
      allPlaces.some((id) => isLive(doc, id))
    );
    if (
      !compareIDs(place, letter) &&
      comesBack(place) &&
      textOf(getItem(doc.store, place) as Item)
    ) {
      return 'gone';
    }
    return { letter, place, places: allPlaces };
  };

  /** Leaves these letters out of what a step brings back, and the rows that would be blank without them. */
  const leaveOut = (gone: ID[], step: Step) => {
    const staying = new Set(restoring.map(({ letter }) => rowOf(doc, letter)));
    const rows: ID[] = [];
    for (const row of new Set(gone.map((letter) => rowOf(doc, letter)))) {
      if (!row?._item || staying.has(row)) continue;
      if (isDeleted(step.deletions, row._item.id)) rows.push(row._item.id);
    }
    step.deletions = without(step.deletions, idsOf([...gone, ...rows]));
    return rows;
  };

  /** Notes that this client took these back, together with the rest of what a step had made. */
  const takeBack = (ids: ID[], step: Ids) => {
    if (ids.length === 0) return;
    ownUnmade.push({ ids: idsOf(ids), step });
    for (const stretch of toStretches(ids)) {
      notes.push({ kind: 'unmade', ...stretch });
    }
  };

  /**
   * Keeps what a step did not make in the rows and text nodes that it takes back. Yjs deletes a row with all that is in
   * it, and the others would take that for text that this person meant to delete. The text goes along with the letters
   * beside it that come back in another row. Without such a letter the row stays. The `stuck` letters count as such text.
   */
  const spareRest = (
    step: Step,
    stuck: typeof restoring,
    isRedo: boolean,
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
    const occupied: ID[] = [];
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
        occupied.push(at.id);
        stay(at);
        at = (at.parent as XmlText)._item;
      }
    }
    // These rows go as soon as the text that keeps them is gone.
    if (!isRedo) takeBack(occupied, step.insertions);
    if (staying.length > 0) {
      // Yjs also deletes what an item came back as, through the original item's redone link.
      const kept = deleteSetOf(staying);
      iterateDeletedStructs(transaction, step.insertions, (item) => {
        if (!(item instanceof Item) || !item.redone) return;
        if (rowIn(item) || isTextNode(item)) {
          if (isDeleted(kept, lastRedone(doc, item).id)) stay(item);
          return;
        }
        if (textOf(item) === null) return;
        for (let i = 0; i < item.length; i++) {
          const from = idAt(item.id, i);
          if (isDeleted(kept, nowAt(from))) staying.push({ from, length: 1 });
        }
      });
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
      const text = itemsIn(doc, from, length, transaction).map(textOf).join('');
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

  /**
   * Forgets that someone else brought back rows of this step when those are gone again. This step then brings back the
   * rows themselves.
   */
  const unlinkRows = ({ deletions }: Step, transaction: Transaction) => {
    const unlink = (item: Item) => {
      if (item.redone?.client !== doc.clientID) item.redone = null;
    };
    iterateDeletedStructs(transaction, deletions, (item) => {
      const row = item instanceof Item && item.redone && rowIn(item);
      if (!row || (item as Item).redone!.client === doc.clientID) return;
      if (!lastRedone(doc, item as Item).deleted) return;
      unlink(item as Item);
      for (const value of row._map.values()) unlink(value);
    });
  };

  /** Notes what this undo would have taken back if someone else had not deleted it. */
  const noteUnmade = (
    { insertions, deletions }: Step,
    transaction: Transaction
  ) => {
    const ids: ID[] = [];
    const isTyped = (id: ID) =>
      ![id, ...index.ancestorsOf(id)].some(index.isCopy) &&
      !index.placesOf(id)?.trail.some((one) => isLive(doc, one));
    iterateDeletedStructs(transaction, insertions, (struct) => {
      if (!struct.deleted || isDeleted(deletions, struct.id)) return;
      if (struct instanceof Item && rowIn(struct)) {
        if (!lastRedone(doc, struct).deleted) return;
        for (let at = struct; ; at = getItem(doc.store, at.redone) as Item) {
          ids.push(at.id);
          if (!at.redone) break;
        }
        return;
      }
      // Yjs can have discarded what this was, so text nodes and attributes count too. Nobody looks those up.
      for (let i = 0; i < struct.length; i++) {
        const id = idAt(struct.id, i);
        if (isTyped(id)) ids.push(id);
      }
    });
    takeBack(ids, insertions);
  };

  /** Notes that a redo makes again what its undo took back. */
  const noteRemade = ({ deletions }: Step, transaction: Transaction) => {
    for (const one of [...ownUnmade]) {
      let isSame = false;
      iterateDeletedStructs(transaction, deletions, ({ id }) => {
        if (isDeleted(one.step, id)) isSame = true;
      });
      if (!isSame) continue;
      ownUnmade.splice(ownUnmade.indexOf(one), 1);
      for (const [client, stretches] of one.ids.clients) {
        for (const { clock, len: length } of stretches) {
          const from = createID(client, clock);
          notes.push({ kind: 'remade', from, length });
        }
      }
    }
  };

  const isUnmade = (id: ID) => isDeleted(unmade, id);

  /** Leaves out rows that their author took back. */
  const leaveUnmade = (step: Step, transaction: Transaction) => {
    const rows: ID[] = [];
    iterateDeletedStructs(transaction, step.deletions, (item) => {
      if (item instanceof Item && rowIn(item) && isUnmade(item.id)) {
        rows.push(item.id);
      }
    });
    step.deletions = without(step.deletions, idsOf(rows));
  };

  /** Removes the rows that their author took back and that only the text which just went had kept. */
  const removeUnmade = (transaction: Transaction) => {
    const rows = new Set<XmlText>();
    iterateDeletedStructs(transaction, transaction.deleteSet, (item) => {
      if (!(item instanceof Item) || !(item.parent instanceof XmlText)) return;
      const row = item.parent;
      if (row._item && !row._item.deleted && isUnmade(row._item.id)) {
        rows.add(row);
      }
    });
    for (const row of rows) removeIfEmpty(row);
  };

  /** Makes a step fit where its letters are now, and types those that Yjs would put in the wrong place. */
  const follow = (step: Step, isRedo: boolean, transaction: Transaction) => {
    if (isRedo) noteRemade(step, transaction);
    else noteUnmade(step, transaction);
    followCuts(step, transaction);
    leaveUnmade(step, transaction);
    unlinkRows(step, transaction);
    const isBack = includeMoved(step, transaction);
    const gone: ID[] = [];
    const takenBack: ID[] = [];
    const coming: { letter: ID; place: ID; places: ID[] }[] = [];
    const letters = lettersIn(step.deletions, transaction);
    // Someone else's cut of these still stands.
    const held = deleteSetOf(
      index
        .runsOf(toStretches(letters), (cut) => isDeleted(step.insertions, cut))
        .filter(({ isCut }) => isCut)
    );
    index.whileUnchanged(() => {
      for (const letter of letters) {
        if (isDeleted(step.insertions, letter) || isBack.has(keyOf(letter))) {
          continue;
        }
        if ([letter, ...index.ancestorsOf(letter)].some(isUnmade)) {
          takenBack.push(letter);
          continue;
        }
        const found = isDeleted(held, letter)
          ? 'gone'
          : findReturn(letter, step);
        if (found === 'gone') gone.push(letter);
        else if (found) coming.push(found);
      }
    });
    const moves: { letter: ID; place: ID }[] = [];
    const isComing = new Set(coming.map(({ letter }) => keyOf(letter)));
    for (const { letter, place, places } of coming) {
      // The step can hold a letter twice, when a repair moved it between two of the edits that it takes back.
      if (index.originsOf(letter).some((id) => isComing.has(keyOf(id)))) {
        gone.push(letter);
        continue;
      }
      moves.push({ letter, place });
      restoring.push({
        letter,
        places: places.map((id) => ({ id, wasLive: isLive(doc, id) })),
      });
    }
    if (gone.length > 0) {
      const rows = leaveOut(gone, step);
      if (held.clients.size > 0)
        heldRows = mergeDeleteSets([heldRows, idsOf(rows)]);
    }
    step.deletions = without(step.deletions, idsOf(takenBack));
    if (isRedo) redoRows(step, transaction);
    const { stuck: isStuck, raised } = putBack(step, moves, transaction);
    returning.push(...raised);
    iterateDeletedStructs(transaction, step.deletions, (item) => {
      if (item instanceof Item && rowIn(item)) returning.push(item);
    });
    const stuck = restoring.filter(({ letter }) => isStuck.has(keyOf(letter)));
    if (stuck.length > 0) {
      restoring = restoring.filter(({ letter }) => !isStuck.has(keyOf(letter)));
      leaveOut(
        stuck.map(({ letter }) => letter),
        step
      );
    }
    spareRest(step, stuck, isRedo, transaction);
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
    const isFromStep = (item: Item) =>
      item.id.client === doc.clientID && item.id.clock >= own;
    for (const [row, { ids, to }] of left) {
      let node: Item | null = null;
      let rest: Item[] = [];
      for (const item of itemsFrom(row._start)) {
        if (ids.has(item)) rest = [];
        else if (!item.deleted && !isFromStep(item)) rest.push(item);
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

  /** Whether an item came back as another one, maybe through several. A link back to it would make a circle. */
  const leadsTo = (item: Item, target: Item) => {
    let at: Item | null = item;
    while (at && at !== target) {
      at = at.redone && (getItem(doc.store, at.redone) as Item);
    }
    return at !== null;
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
      if (struct.redone || canReturn(struct, step)) does = true;
    });
    return does;
  };

  /** Call it when an undo has changed the document. Returns where the letters and the rows went that came back. */
  const finish = (transaction: Transaction): (Move | UndoNote)[] => {
    const own = transaction.beforeState.get(doc.clientID) ?? 0;
    const rows = [...new Set(returning)].flatMap(
      ({ id: from, redone: to }): UndoNote[] =>
        to && to.client === doc.clientID && to.clock >= own
          ? [{ kind: 'row', from, to }]
          : []
    );
    rows.push(...notes);
    returning = [];
    notes = [];
    const moved: [ID, ID][] = [];
    const restored: [ID, ID][] = [];
    const returned: [ID, ID][] = [];
    for (const { letter, places } of restoring) {
      const back = redoneAs(letter, own);
      if (!back) continue;
      for (const { id, wasLive } of places) {
        (wasLive ? moved : restored).push([id, back]);
      }
      // Whoever made this copy has to know that it is back, wherever the letter has been since.
      if (!places.some(({ id }) => compareIDs(id, letter))) {
        returned.push([letter, back]);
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
    addToClosed(doc, transaction, () => removeUnmade(transaction));
    joinNewNodes(transaction);
    // Yjs sorted these before, and looks them up by halves.
    for (const stretches of transaction.deleteSet.clients.values()) {
      stretches.sort((a, b) => a.clock - b.clock);
    }
    return [
      ...toMoves(moved),
      ...toMoves(restored, 'restored'),
      ...toMoves(returned, 'returned'),
      ...rows,
    ];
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
      if (!managers.has(undoManager)) {
        managers.add(undoManager);
        keepUndoSteps(undoManager);
      }
      const steps = undoManager.undoing
        ? undoManager.undoStack
        : undoManager.redoStack;
      // Yjs takes the cuts of a step out and puts them back only within the scope.
      undoManager.addToScope(cutsOf(doc));
      for (const step of [...steps].reverse()) {
        follow(step, undoManager.redoing, transaction);
        wasTooLong = index.isOverworked();
        if (doesSomething(step, transaction)) return;
      }
    },

    /**
     * Learns what undo and redo of someone else did. When they brought a row back, this client goes on with the new one,
     * as Yjs does with a row that the client brought back itself.
     */
    learn(news: UndoNote[]) {
      for (const note of news) {
        if (note.kind !== 'row') {
          const ids = deleteSetOf([note]);
          unmade =
            note.kind === 'unmade'
              ? mergeDeleteSets([unmade, ids])
              : without(unmade, ids);
          continue;
        }
        const from = getItem(doc.store, note.from);
        const to = getItem(doc.store, note.to);
        // Yjs discards a deleted row that no undo step of this client needs.
        if (!(from instanceof Item) || !(to instanceof Item)) continue;
        if (!rowIn(from) || !rowIn(to)) continue;
        if (!from.deleted || from.redone || leadsTo(to, from)) continue;
        markRedone(from, to.id);
        if (from.keep) keepContent(to);
        const attributes = rowIn(to)!._map;
        for (const [key, old] of rowIn(from)!._map) {
          const held = attributes.get(key);
          if (held && !old.redone) markRedone(old, held.id);
        }
      }
    },

    wasTooLong: () => wasTooLong,

    /** Call it when that transaction is done. */
    finishUndo: finish,

    /** Which of these letters nobody cuts any more, though no copy is there. Only for text that this client still has. */
    findReleased: (letters: Stretch[]) =>
      index.runsOf(letters).flatMap(({ copies, live, isCut, length }) => {
        if (isCut || live.length > 0) return [];
        const from = copies.find((id) => {
          const item = getItem(doc.store, id);
          return item instanceof Item && textOf(item) !== null;
        });
        return from ? [{ from, length }] : [];
      }),

    /**
     * Brings those letters back. When several people undo at the same moment, each of them leaves the letter away for
     * the others' cuts, so each brings it back here. The copies cross, and one of them stays.
     */
    release(letters: Stretch[], transaction: Transaction) {
      const step = {
        insertions: createDeleteSet(),
        deletions: withRows(letters),
      };
      follow(step, false, transaction);
      return finish(transaction);
    },
  };
}
