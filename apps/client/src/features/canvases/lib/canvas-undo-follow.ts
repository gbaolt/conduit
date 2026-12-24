import {
  compareIDs,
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
import { type Move, toMoves } from './canvas-move-log';
import {
  attributesOf,
  copyItems,
  idAt,
  isLive,
  isTextNode,
  itemsFrom,
  offsetOf,
  PLAIN_TEXT,
  removeItem,
  rowOf,
  textOf,
  tidyRows,
} from './canvas-text-rows';

type Ids = Transaction['deleteSet'];
/** One step of undo or redo. It deletes what is in `insertions` and brings back what is in `deletions`. */
type Step = UndoManager['undoStack'][number];

/** A letter that a step moved, and where it is now. */
type Copy = { letter: ID; live: ID[] };

const idsOf = (letters: ID[]): Ids => {
  const ids = createDeleteSet();
  for (const { client, clock } of letters) {
    const of = ids.clients.get(client);
    if (of) of.push({ clock, len: 1 });
    else ids.clients.set(client, [{ clock, len: 1 }]);
  }
  return mergeDeleteSets([ids]);
};

const isLiveNode = (item: Item) => !item.deleted && isTextNode(item);

const isSame = (some: [string, unknown][], others: [string, unknown][]) => {
  const values = new Map(others);
  return (
    some.length === others.length &&
    some.every(([key, value]) => values.get(key) === value)
  );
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
      getItemCleanEnd(transaction, doc.store, idAt(letter, length - 1));
      getItemCleanStart(transaction, letter);
      const items: Item[] = [];
      for (let at = 0; at < length; at += items.at(-1)!.length) {
        items.push(getItem(doc.store, idAt(letter, at)) as Item);
      }
      const row = rowOf(doc, place)!;
      const own = getItem(doc.store, place) as Item;
      let at = offsetOf(doc, place);
      if (!hasNode(own, step)) {
        let node: Item | null = own;
        while (node && !isTextNode(node)) node = node.left;
        row.insertEmbed(at, new YMap(node ? attributesOf(node) : PLAIN_TEXT));
        at++;
      }
      const first = {
        client: doc.clientID,
        clock: getState(doc.store, doc.clientID),
      };
      row.insert(at, items.map(textOf).join(''));
      for (const item of items) {
        item.redone = idAt(first, item.id.clock - letter.clock);
      }
      start = end;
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

  const rowsIn = ({ deletions }: Step, transaction: Transaction) => {
    const rows: XmlText[] = [];
    iterateDeletedStructs(transaction, deletions, (struct) => {
      if (!(struct instanceof Item)) return;
      const { type } = struct.content as Partial<ContentType>;
      if (type instanceof XmlText) rows.push(type);
    });
    return rows;
  };

  /**
   * Letters behind a row break that this step makes again, where someone else moved them since. They count while they
   * are in one row with the letter before the break. Otherwise someone else's break is between the two.
   */
  const findJoined = (copies: Copy[], rows: XmlText[]) => {
    if (rows.length === 0) return [];
    const keyOf = ({ client, clock }: ID) => `${client}:${clock}`;
    const all = new Set(copies.flatMap(({ live }) => live.map(keyOf)));
    const joined: ID[] = [];
    let last: ID | null = null;
    let before: ID | null = null;
    for (const { letter, live } of copies) {
      if (!last || !compareIDs(letter, idAt(last, 1))) {
        before = null;
        for (const id of [letter, ...index.originsOf(letter)]) {
          before ??=
            index.findBefore(id, (one) => all.has(keyOf(one)))?.keep ?? null;
        }
      }
      last = letter;
      // Yjs puts a row back where it was. Above the letter before the break, it would turn the text around.
      const isBelow = ({ _start: first }: XmlText) =>
        before && first && index.compareRows(first.id, before) > 0;
      if (!before || !rows.every(isBelow)) continue;
      const row = rowOf(doc, before);
      joined.push(...live.filter((id) => rowOf(doc, id) === row));
    }
    return joined;
  };

  const follow = (step: Step, transaction: Transaction) => {
    for (const { row, insertions, deletions } of remade) {
      if (!isDeleted(step.insertions, row)) continue;
      step.insertions = mergeDeleteSets([step.insertions, insertions]);
      step.deletions = mergeDeleteSets([step.deletions, deletions]);
    }

    const typed: ID[] = [];
    const copies: Copy[] = [];
    for (const letter of movedIn(step.insertions)) {
      const trail = index.placesOf(letter)?.trail ?? [];
      const live = trail.filter((id) => isLive(doc, id));
      if (index.isCopy(letter)) copies.push({ letter, live });
      else typed.push(...live);
    }
    typed.push(...findJoined(copies, rowsIn(step, transaction)));
    if (typed.length > 0) {
      step.insertions = mergeDeleteSets([step.insertions, idsOf(typed)]);
    }

    const isOwn = (id: ID) => isDeleted(step.insertions, id);
    const comesBack = (id: ID) => isDeleted(step.deletions, id) && !isOwn(id);
    /** Whether the row of this letter is there once this step is done. It takes the letters in it along. */
    const canHold = (id: ID) => {
      for (let row = rowOf(doc, id); row; ) {
        const item = row._item;
        if (!item) return true;
        if (isOwn(item.id) || (item.deleted && !comesBack(item.id))) {
          return false;
        }
        row = item.parent instanceof XmlText ? item.parent : null;
      }
      return false;
    };
    const gone: ID[] = [];
    const moves: { letter: ID; place: ID }[] = [];
    restoring = [];
    for (const letter of lettersIn(step.deletions, transaction)) {
      if (isOwn(letter)) continue;
      const found = index.placesOf(letter);
      if (!found) continue;
      const { trail, places } = found;
      const isElsewhere = trail.some(
        (id) => isLive(doc, id) && !isOwn(id) && canHold(id)
      );
      // Someone else deleted the copy that this step made.
      const wasErased = trail.some(
        (id) =>
          isOwn(id) && index.isErased(id) && !isDeleted(step.deletions, id)
      );
      if (isElsewhere || wasErased) {
        gone.push(letter);
        continue;
      }
      const others = trail.filter((id) => !isOwn(id) && canHold(id));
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
      if (!compareIDs(place, letter)) {
        if (comesBack(place) && textOf(getItem(doc.store, place) as Item)) {
          gone.push(letter);
          continue;
        }
        moves.push({ letter, place });
      }
      restoring.push({
        letter,
        places: places.map((id) => ({ id, wasLive: isLive(doc, id) })),
      });
    }
    if (gone.length > 0) {
      const staying = new Set(
        restoring.map(({ letter }) => rowOf(doc, letter))
      );
      // A row whose text is all somewhere else would come back blank.
      for (const row of new Set(gone.map((letter) => rowOf(doc, letter)))) {
        if (row?._item && !staying.has(row)) gone.push(row._item.id);
      }
      step.deletions = without(step.deletions, idsOf(gone));
    }
    const isMoving = new Set(moves.map(({ letter }) => letter));
    const known = new Map<Item, boolean>();
    for (const { letter } of restoring) {
      if (isMoving.has(letter) || !canHold(letter)) continue;
      const item = getItem(doc.store, letter) as Item;
      if (!known.has(item)) known.set(item, hasNode(item, step));
      if (!known.get(item)) moves.push({ letter, place: letter });
    }
    typeAgain(moves, step, transaction);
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
        if (!end || !isSame(attributesOf(end), attributes)) {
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
      if (struct instanceof Item && !isDeleted(step.insertions, struct.id)) {
        does = true;
      }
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
        let item = struct instanceof Item ? struct : null;
        while (item && !item.keep) {
          item.keep = true;
          item = (item.parent as XmlText)._item;
        }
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
        follow(step, transaction);
        if (doesSomething(step, transaction)) return;
      }
    },

    /** Call it when that transaction is done. Returns where the letters went that came back. */
    finish(transaction: Transaction): Move[] {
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
      moved.push(...bringRest(own, transaction));
      restoring = [];
      tidyRows(transaction);
      // Yjs sorted these before, and looks them up by halves.
      for (const stretches of transaction.deleteSet.clients.values()) {
        stretches.sort((a, b) => a.clock - b.clock);
      }
      return [...toMoves(moved), ...toMoves(restored, 'restored')];
    },
  };
}
