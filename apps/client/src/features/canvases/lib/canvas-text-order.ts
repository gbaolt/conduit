import {
  createDeleteSet,
  createID,
  type Doc,
  getItem,
  getState,
  type ID,
  isDeleted,
  Item,
  mergeDeleteSets,
  type Transaction,
  XmlText,
} from 'yjs';

import { CROSSED_EDITS, type MoveIndex } from './canvas-move-index';
import {
  changedLog,
  changedMoves,
  type Move,
  toMoves,
} from './canvas-move-log';
import {
  deleteSetOf,
  idAt,
  insertText,
  isLive,
  itemsFrom,
  nodeAttributesOf,
  offsetOf,
  removeLetters,
  rowOf,
  type Stretch,
  textItems,
  textOf,
  wasText,
} from './canvas-text-rows';

/** Letters that were side by side and still are. */
type Run = {
  /** The first and the last of them, as they were. */
  was: [first: ID, last: ID];
  now: Stretch[];
  row: XmlText | null;
  length: number;
  /** How many of them everyone has in their order. */
  weight: number;
  /** How many letters are in front of them now. */
  rank: number;
  isMisplaced: boolean;
};

/** Letters of an earlier order, and where they are now. */
type Found = { was: ID; now: Stretch; rank: number; isThere: boolean };

/** What crossing edits left in another order. */
export type Misplaced = { seen: Seen; runs: Run[] };

/** An order of letters that crossing edits have to keep. */
type Seen = {
  order: Stretch[];
  /** What the document held then. */
  since: Transaction['beforeState'];
  /** Letters that someone put in another order on purpose since then. */
  onPurpose: Stretch[];
  /** Letters that someone else put back in the order they know. */
  putBack: Stretch[];
  /** Letters that are gone, though nobody erased them. Their author puts them back. */
  missing: ID[];
};

/** Letters come back within seconds, so older orders no longer matter. */
const MAX_WAITING = 5;

const toLetters = (stretches: Stretch[]): Stretch[] =>
  stretches.flatMap(({ from, length }) =>
    Array.from({ length }, (_, i) => ({ from: idAt(from, i), length: 1 }))
  );

/** The letters that are not in `some`. */
const leaveOut = (letters: Stretch[], some: Stretch) =>
  letters.flatMap((one) => {
    const { from, length } = one;
    const start = some.from.clock - from.clock;
    const end = start + some.length;
    if (some.from.client !== from.client || start >= length || end <= 0) {
      return [one];
    }
    const rest: Stretch[] = [];
    if (start > 0) rest.push({ from, length: start });
    if (end < length)
      rest.push({ from: idAt(from, end), length: length - end });
    return rest;
  });

/** Leaves out all but one of the copies that a letter had, since they are in one place now. */
function withoutDoubles(found: Found[]) {
  const taken = new Set<number>();
  const take = ({ rank, now }: Found) => {
    if (taken.has(rank)) return false;
    for (let i = 0; i < now.length; i++) taken.add(rank + i);
    return true;
  };
  for (const one of found) if (one.isThere) take(one);
  // The last copy is the one that stays, so its place counts.
  const kept = [...found].reverse().filter((one) => one.isThere || take(one));
  return kept.reverse();
}

const lengthOf = (row: XmlText | null) => {
  let length = 0;
  for (let item = row?._start; item; item = item.right) {
    if (!item.deleted && textOf(item) !== null) length += item.length;
  }
  return length;
};

/**
 * Marks what is not in the longest text that is still in order. Everyone finds the same one. Text that fills a row
 * counts for more than any other, since moving it would take a row break away.
 */
function markMisplaced(runs: Run[]) {
  const total = runs.reduce((sum, { weight }) => sum + weight, 0);
  const best: { weight: number; before: number }[] = [];
  let last = 0;
  runs.forEach(({ rank, length, weight, row }, i) => {
    const own = length === lengthOf(row) ? total + weight : weight;
    let before = -1;
    for (let j = 0; j < i; j++) {
      if (runs[j]!.rank > rank) continue;
      if (before < 0 || best[j]!.weight > best[before]!.weight) before = j;
    }
    best.push({ weight: own + (best[before]?.weight ?? 0), before });
    if (best[i]!.weight > best[last]!.weight) last = i;
  });
  for (const run of runs) run.isMisplaced = true;
  for (let i = last; i >= 0; i = best[i]!.before) runs[i]!.isMisplaced = false;
}

/**
 * Tells whether someone typed a letter in an edit that also wrote old text again, as the code highlighter does. The
 * people whose edits crossed that one do not have the letter in their order. If it counted, each side could pick
 * other text to put back. Yjs does not record which letters came in one edit, so letters that one client numbered in
 * a row count as one.
 */
function createAddedCheck(doc: Doc, index: MoveIndex) {
  const known = new Map<Item, boolean>();
  const textAt = (client: number, clock: number) => {
    if (clock < 0 || clock >= getState(doc.store, client)) return null;
    const item = getItem(doc.store, createID(client, clock));
    return item instanceof Item && wasText(item) ? item : null;
  };
  return (letter: ID) => {
    const first = index.isCopy(letter)
      ? index.originsOf(letter).find((id) => !index.isCopy(id))
      : letter;
    if (!first) return false;
    const { client, clock } = first;
    const text = textAt(client, clock);
    if (!text) return false;
    const answer = known.get(text);
    if (answer !== undefined) return answer;
    const run = [text];
    const startOf = ({ id }: Item) => id.clock;
    const endOf = ({ id, length }: Item) => id.clock + length;
    let start = startOf(text);
    for (let one = textAt(client, start - 1); one; ) {
      run.push(one);
      start = startOf(one);
      one = textAt(client, start - 1);
    }
    let end = endOf(text);
    for (let one = textAt(client, end); one; ) {
      run.push(one);
      end = endOf(one);
      one = textAt(client, end);
    }
    // A copy of these same letters came in a later edit, so it says nothing about the one that typed them.
    const isNear = (id: ID) =>
      id.client === client && id.clock >= start && id.clock < end;
    const hasCopy = run.some(({ id, length }) =>
      index.hasCopy(id, length, isNear)
    );
    for (const one of run) known.set(one, hasCopy);
    return hasCopy;
  };
}

/** Compares an earlier order of letters with where they are now. */
function createOrderComparison(doc: Doc, index: MoveIndex) {
  const root = doc.get('root', XmlText);

  /**
   * Where the letters of `order` are now. Letters that crossed a move that was meant to change the order are left out.
   * Empty when all are in order.
   */
  return (order: Stretch[], follow: (letter: ID) => Stretch | null) => {
    const ranks = new Map<Item, number>();
    let count = 0;
    for (const item of textItems(root)) {
      if (item.deleted) continue;
      ranks.set(item, count);
      count += item.length;
    }
    const found: Found[] = [];
    for (const { from, length } of order) {
      for (let i = 0; i < length; ) {
        const was = idAt(from, i);
        const isThere = isLive(doc, was);
        const at = isThere ? { from: was, length } : follow(was);
        const item = at && getItem(doc.store, at.from);
        const start = item instanceof Item ? ranks.get(item) : undefined;
        if (!at || !(item instanceof Item) || start === undefined) {
          i++;
          continue;
        }
        const offset = at.from.clock - item.id.clock;
        const size = Math.min(at.length, item.length - offset, length - i);
        const now = { from: at.from, length: size };
        found.push({ was, now, rank: start + offset, isThere });
        i += size;
      }
    }
    const runs: Run[] = [];
    for (const { was, now, rank } of withoutDoubles(found)) {
      const row = rowOf(doc, now.from);
      const end = idAt(was, now.length - 1);
      const last = runs.at(-1);
      if (last?.row === row && last.rank + last.length === rank) {
        last.was[1] = end;
        last.now.push(now);
        last.length += now.length;
      } else {
        runs.push({
          was: [was, end],
          now: [now],
          row,
          length: now.length,
          weight: 0,
          rank,
          isMisplaced: false,
        });
      }
    }
    if (runs.every(({ rank }, i) => i === 0 || rank > runs[i - 1]!.rank)) {
      return [];
    }
    const isAdded = createAddedCheck(doc, index);
    for (const run of runs) {
      run.weight = toLetters(run.now).filter(
        ({ from }) => !isAdded(from)
      ).length;
    }
    markMisplaced(runs);
    return runs;
  };
}

/** Letters right after this text that the order does not have. They were typed or brought back there. */
function findFollowing(
  doc: Doc,
  { from, length }: Stretch,
  known: Transaction['deleteSet']
) {
  const following: Stretch[] = [];
  const last = idAt(from, length - 1);
  const first = getItem(doc.store, last) as Item;
  let start = last.clock - first.id.clock + 1;
  for (const item of itemsFrom(first)) {
    if (item.deleted) continue;
    if (textOf(item) === null) break;
    for (let i = start; i < item.length; i++) {
      const letter = idAt(item.id, i);
      if (isDeleted(known, letter)) return following;
      following.push({ from: letter, length: 1 });
    }
    start = 0;
  }
  return following;
}

/**
 * Keeps letters in the order this person saw them in. A row break, a join and a change of format each write text again
 * somewhere else, and none of them changes the order. When two of them cross, Yjs orders the new text by who wrote it,
 * so what was in front can end up behind.
 */
export function createOrderKeeper(doc: Doc, index: MoveIndex) {
  const root = doc.get('root', XmlText);
  const compare = createOrderComparison(doc, index);

  const findKept = (letter: ID) => {
    const { settled, length } = index.settleRun(letter);
    return settled.keep && { from: settled.keep, length };
  };

  /** Letters that this person only saw where edits left them, so it cannot tell where they belong. */
  let doubted = createDeleteSet();
  let doubtedFor = 0;
  const isDoubted = (letter: ID) =>
    [letter, ...index.originsOf(letter)].some((id) => isDeleted(doubted, id));

  const doubt = (letters: Stretch[]) => {
    if (letters.length === 0) return;
    doubted = mergeDeleteSets([doubted, deleteSetOf(letters)]);
    doubtedFor = CROSSED_EDITS;
  };

  /**
   * Doubts the letters that this person first met while other edits moved text. Where they are now can be a place
   * they are about to leave.
   */
  const doubtArrived = ({ order, since }: Seen) => {
    let known: Transaction['deleteSet'] | null = null;
    const arrived: Stretch[] = [];
    // Undo brings a letter back as a new one, which has no origins.
    const kept = () =>
      order.flatMap(({ from, length }) => {
        const found: Stretch[] = [];
        for (let i = 0; i < length; ) {
          const letter = idAt(from, i);
          const run = index.settleRun(letter);
          const size = Math.min(run.length, length - i);
          const { keep } = run.settled;
          if (keep && !isLive(doc, letter)) {
            found.push({ from: keep, length: size });
          }
          i += size;
        }
        return found;
      });
    for (const item of textItems(root)) {
      const { id, length, deleted } = item;
      if (deleted || id.clock < (since.get(id.client) ?? 0)) continue;
      known ??= mergeDeleteSets([deleteSetOf([...order, ...kept()]), doubted]);
      for (let i = 0; i < length; i++) {
        const letter = idAt(id, i);
        const places = [letter, ...index.originsOf(letter)];
        const isOwn = id.client === doc.clientID && places.length === 1;
        if (isOwn || places.some((one) => isDeleted(known!, one))) continue;
        arrived.push({ from: letter, length: 1 });
      }
    }
    doubt(arrived);
  };

  /** The letters that were there before this edit, in order. */
  const read = ({ beforeState, deleteSet }: Transaction) => {
    const order: Stretch[] = [];
    for (const { id, length, deleted } of textItems(root)) {
      if (id.clock >= (beforeState.get(id.client) ?? 0)) continue;
      if (deleted && !isDeleted(deleteSet, id)) continue;
      order.push({ from: id, length });
    }
    if (doubtedFor === 0) return order;
    return toLetters(order).filter(({ from }) => !isDoubted(from));
  };

  const findMissing = (order: Stretch[]) =>
    order.flatMap(({ from, length }) => {
      const missing: ID[] = [];
      for (let i = 0; i < length; ) {
        const run = index.settleRun(idAt(from, i));
        const end = Math.min(length, i + run.length);
        for (; i < end; i++) {
          if (run.settled.isLost) missing.push(idAt(from, i));
        }
      }
      return missing;
    });

  const isOneOf = (letters: Stretch[]) => {
    const set = deleteSetOf(letters);
    const isIn = (id: ID) => isDeleted(set, id);
    return ({ from }: Stretch) =>
      index.placesOf(from)?.trail.some(isIn) ?? false;
  };

  /** Where the letters are after an edit that crossed others, or nothing when they are in order. */
  const compareNow = ({ order, onPurpose, putBack }: Seen) => {
    const placed = [...onPurpose, ...putBack];
    if (placed.length === 0) return compare(order, findKept);
    const isPlaced = isOneOf(placed);
    return compare(
      toLetters(order).filter((letter) => !isPlaced(letter)),
      findKept
    );
  };

  /**
   * Doubts the letters that someone else put back in an order this person does not know. The crossing that did it may
   * not be over, and the person who knows the order settles it.
   */
  const doubtPutBack = ({ order, onPurpose, putBack }: Seen) => {
    if (putBack.length === 0) return;
    const isPlaced = isOneOf(onPurpose);
    const known = toLetters(order).filter((letter) => !isPlaced(letter));
    if (compare(known, findKept).length === 0) return;
    doubt(
      known.filter(isOneOf(putBack)).flatMap(({ from }) => findKept(from) ?? [])
    );
  };

  /** The order before the remote edits that are being settled. */
  let current: Seen | null = null;
  /** Whether those edits or a repair since then moved letters. */
  let hasMoved = false;
  /** Orders with letters that have yet to come back. */
  let waiting: Seen[] = [];

  return {
    read,

    /** Remembers the order that a remote edit or a repair found. */
    watch(transaction: Transaction) {
      if (transaction.beforeState.size === 0) return;
      const logChanged = changedLog(transaction);
      const hasMoveEntries = changedMoves(transaction);
      if (
        logChanged &&
        !hasMoveEntries &&
        transaction.changed.size === 1 &&
        transaction.deleteSet.clients.size === 0
      ) {
        return;
      }
      if (doubtedFor > 0) doubtedFor--;
      else doubted = createDeleteSet();
      if (hasMoveEntries) hasMoved = true;
      if (hasMoved || transaction.deleteSet.clients.size > 0) {
        current ??= {
          order: read(transaction),
          since: transaction.beforeState,
          onPurpose: [],
          putBack: [],
          missing: [],
        };
      }
    },

    /** These letters are at a place that nobody chose. */
    doubt,
    isDoubted: (letter: ID) => doubtedFor > 0 && isDoubted(letter),

    /** These letters are copies of others in the order, though they looked like new text. */
    forget(copies: Stretch[]) {
      for (const seen of current ? [current, ...waiting] : waiting) {
        for (const copy of copies) seen.order = leaveOut(seen.order, copy);
      }
    },

    /** Someone put these letters in another order on purpose, or back in the order they know. */
    accept(placed: Stretch[], ordered: Stretch[]) {
      for (const seen of current ? [current, ...waiting] : waiting) {
        seen.onPurpose = seen.onPurpose.concat(placed);
        seen.putBack = seen.putBack.concat(ordered);
      }
    },

    /** The letters that crossing edits left in another order. Ask when the letters have one copy each. */
    findMisplaced(): Misplaced | null {
      const isBack = (id: ID) => index.settle(id).keep !== null;
      const ready = waiting.filter(({ missing }) => missing.some(isBack));
      if (current && hasMoved) ready.push(current);
      for (const seen of ready) {
        const runs = compareNow(seen);
        if (runs.length > 0) return { seen, runs };
      }
      if (current && hasMoved) {
        doubtArrived(current);
        doubtPutBack(current);
      }
      for (const seen of ready) seen.missing = findMissing(seen.order);
      waiting = [...waiting.filter((one) => !ready.includes(one)), ...ready]
        .filter(({ missing }) => missing.length > 0)
        .slice(-MAX_WAITING);
      current = null;
      hasMoved = false;
      return null;
    },

    /** The letters that an edit of this person put in another order. */
    findReordered(order: Stretch[], moves: Move[]) {
      const follow = ({ client, clock }: ID) => {
        for (const { from, to, length } of moves) {
          const offset = clock - from.clock;
          if (from.client !== client || offset < 0 || offset >= length)
            continue;
          return { from: idAt(to, offset), length: length - offset };
        }
        return null;
      };
      return compare(order, follow).flatMap(({ now, isMisplaced }) =>
        isMisplaced ? now : []
      );
    },

    /** Types the misplaced letters again beside the letters they were beside. */
    putBack({ seen, runs }: Misplaced, transaction: Transaction): Move[] {
      const links: [ID, ID][] = [];
      const known = deleteSetOf(runs.flatMap(({ now }) => now));
      /** The last letter of the run before, where it is now. */
      let end: ID | null = null;
      runs.forEach((run, i) => {
        const { was, now } = run;
        const lastNow = now.at(-1)!;
        if (!run.isMisplaced) {
          end = idAt(lastNow.from, lastNow.length - 1);
          return;
        }
        const next = runs.slice(i + 1).find((one) => !one.isMisplaced);
        const isBeside = (letter: ID | undefined) =>
          letter && rowOf(doc, letter) === rowOf(doc, was[0]);
        const goesBefore =
          next &&
          (!end || (!isBeside(runs[i - 1]?.was[1]) && isBeside(next.was[0])));
        const beside: ID = goesBefore ? next.now[0]!.from : end!;
        let at = offsetOf(doc, beside) + (goesBefore ? 0 : 1);
        const row = rowOf(doc, beside)!;
        for (const { from, length } of [
          ...now,
          ...findFollowing(doc, lastNow, known),
        ]) {
          const item = getItem(doc.store, from) as Item;
          const start = from.clock - item.id.clock;
          const text = textOf(item)!.slice(start, start + length);
          const typed = insertText(row, at, text, nodeAttributesOf(item));
          for (let k = 0; k < length; k++) {
            links.push([idAt(from, k), idAt(typed, k)]);
          }
          removeLetters({ from, length }, transaction);
          // Only now, since the letters that went can have been in front of these.
          at = offsetOf(doc, typed) + length;
          end = idAt(typed, length - 1);
        }
      });
      const moves = toMoves(links);
      // A later order can be one that crossing edits had already mixed up, so it does not get to undo this.
      for (const other of current ? [...waiting, current] : waiting) {
        if (other === seen) continue;
        other.onPurpose.push(
          ...moves.map(({ to, length }) => ({ from: to, length }))
        );
      }
      return moves;
    },
  };
}
