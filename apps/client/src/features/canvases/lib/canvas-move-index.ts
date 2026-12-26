import {
  compareIDs,
  createDeleteSet,
  type Doc,
  getItem,
  type ID,
  isDeleted,
  Item,
  mergeDeleteSets,
  type Transaction,
} from 'yjs';

import {
  type Mark,
  type Move,
  readNewEntries,
  REPAIR,
} from './canvas-move-log';
import { createRowOrder } from './canvas-row-order';
import {
  countUpTo,
  covers,
  createStretchIndex,
  type Work,
} from './canvas-stretch-index';
import {
  idAt,
  isLive,
  isTextNode,
  rowOf,
  type Stretch,
  textOf,
} from './canvas-text-rows';

/**
 * The most letters to look at for one edit and its repairs, about a second of work. Two people who split the same
 * row of 100,000 letters need half of it. A log made to lead in circles would need billions. Past the limit the
 * crossings of that edit stay as Yjs merged them.
 */
const MAX_STEPS = 2_000_000;

/** After this many edits everyone has settled a crossing. */
export const CROSSED_EDITS = 50;

/** Reading a row back and forth goes through a few stretches at a time. */
const MAX_RECENT = 8;

/** Every recorded move, and what became of a letter because of them. */
export function createMoveIndex(doc: Doc) {
  const work: Work = { steps: 0 };
  const isOverworked = () => work.steps > MAX_STEPS;
  const known: Move[] = [];
  const movesFrom = createStretchIndex<{ to: ID; isRestored: boolean }>(work);
  const movesTo = createStretchIndex<ID>(work);
  const homeless = createStretchIndex<null>(work);
  /** Where undo brought back copies that had moved on before. It crosses nothing. */
  const returns = createStretchIndex<ID>(work);
  /** Where a restored letter came from, so `findCrossed` can trace back through concurrent undos without marking it a copy. */
  const restoredFrom = createStretchIndex<ID>(work);
  /** Letters that came back together with their row. */
  const recreated = createStretchIndex<null>(work);
  /** Letters that someone erased, whatever moved them since. */
  const marked = createStretchIndex<null>(work);
  let hasMarks = false;
  /** Standing cuts per letter, storing the cutting client id. */
  const cuts = createStretchIndex<number>(work);
  const uncuts = createStretchIndex<number>(work);
  let hasCuts = false;
  const ordered = createStretchIndex<null>(work);
  const compareRows = createRowOrder(doc);
  let erased = createDeleteSet();

  const linksFrom = (id: ID) => {
    const links: ID[] = [];
    for (const move of movesFrom.near(id)) {
      if (covers(move, id))
        links.push(idAt(move.value.to, id.clock - move.start));
    }
    return links;
  };

  /** Where undo brought this copy back, though the letter had moved on from here. */
  const returnsOf = (id: ID) =>
    returns
      .near(id)
      .filter((one) => covers(one, id))
      .map(({ start, value }) => idAt(value, id.clock - start));

  /**
   * Every place a letter ended up, and in `trail` also those it passed. More than one place means that edits
   * crossed. Null when the log leads through more letters than its moves can explain: one move takes a letter to
   * one place, and to a second one only in a row that held the letter twice.
   */
  const placesOf = (letter: ID) => {
    const mostLetters = 1000 + 2 * known.length;
    const trail: ID[] = [];
    const seen = new Map<number, Set<number>>();
    const places: ID[] = [];
    const rest = [letter];
    for (let id = rest.pop(); id; id = rest.pop()) {
      const clocks = seen.get(id.client) ?? new Set();
      if (clocks.has(id.clock)) continue;
      if (trail.push(id) > mostLetters || isOverworked()) return null;
      seen.set(id.client, clocks.add(id.clock));
      const links = linksFrom(id);
      if (links.length === 0 || isLive(doc, id)) places.push(id);
      for (const link of links.reverse()) rest.push(link);
    }
    return { places: places.length > 0 ? places : [letter], trail };
  };

  /** Marks a letter as erased, with every copy that moves made of it. */
  const mark = (letter: ID) => {
    const rest = [letter];
    for (let id = rest.pop(); id && !isOverworked(); id = rest.pop()) {
      if (marked.has(id)) continue;
      marked.add(id, 1, null);
      hasMarks = true;
      for (const move of movesFrom.near(id)) {
        if (!covers(move, id) || move.value.isRestored) continue;
        rest.push(idAt(move.value.to, id.clock - move.start));
      }
    }
  };

  /** Someone deleted the letter itself, rather than moving it or replacing the row around it. */
  const isErased = (id: ID) =>
    marked.has(id) ||
    (isDeleted(erased, id) && linksFrom(id).length === 0 && !homeless.has(id));

  const add = (entry: Move | Mark) => {
    const { from, length } = entry;
    if (!('to' in entry)) {
      if (entry.kind === 'homeless') homeless.add(from, length, null);
      if (entry.kind === 'ordered') ordered.add(from, length, null);
      if (entry.kind === 'erased') {
        for (let i = 0; i < length && !isOverworked(); i++) mark(idAt(from, i));
      }
      if (entry.kind === 'cut' && entry.by !== undefined) {
        cuts.add(from, length, entry.by);
        hasCuts = true;
      }
      if (entry.kind === 'uncut' && entry.by !== undefined) {
        uncuts.add(from, length, entry.by);
      }
      return;
    }
    if (entry.kind === 'returned') {
      returns.add(from, length, entry.to);
      return;
    }
    known.push(entry);
    const isRestored = entry.kind !== 'move';
    movesFrom.add(from, length, { to: entry.to, isRestored });
    if (isRestored) restoredFrom.add(entry.to, length, from);
    if (hasMarks && !isRestored) {
      for (let i = 0; i < length && !isOverworked(); i++) {
        if (marked.has(idAt(from, i))) mark(idAt(entry.to, i));
      }
    }
    // What undo brought back stays where it was, so it goes along with its neighbors as typed letters do.
    if (entry.kind === 'move') movesTo.add(entry.to, length, from);
    else if (rowOf(doc, from) !== rowOf(doc, entry.to)) {
      recreated.add(entry.to, length, null);
    }
  };

  /**
   * The letters of a stretch that someone else erased before this edit. The edit itself can delete the letter too, as
   * a move does.
   */
  const findErased = (
    { from, length }: Stretch,
    { deleteSet }: Transaction
  ) => {
    const letters: ID[] = [];
    for (let i = 0; i < length && !isOverworked(); i++) {
      const id = idAt(from, i);
      if (isErased(id) && !marked.has(id) && !isDeleted(deleteSet, id)) {
        letters.push(id);
      }
    }
    return letters;
  };

  const trace = (letter: ID, indexes: (typeof movesTo)[]) => {
    // A letter has few of them, so reading the list is faster than looking one up.
    const found = [letter];
    for (let i = 0; i < found.length && !isOverworked(); i++) {
      const id = found[i]!;
      for (const idx of indexes) {
        for (const move of idx.near(id)) {
          if (!covers(move, id)) continue;
          const origin = idAt(move.value, id.clock - move.start);
          if (!found.some((one) => compareIDs(one, origin))) found.push(origin);
        }
      }
    }
    return found.slice(1);
  };

  /** Every place a letter was at before, the last one first. */
  const originsOf = (letter: ID) => trace(letter, [movesTo]);

  /** Every place a letter was at before, including through `restored` links, for crossing detection. */
  const ancestorsOf = (letter: ID) => trace(letter, [movesTo, restoredFrom]);

  /** Every copy of `letter` across all moves and restores (its connected component). */
  const familyOf = (letter: ID) => {
    const ancestors = [letter, ...ancestorsOf(letter)];
    const roots = ancestors.filter(
      (id) =>
        !movesTo.near(id).some((m) => covers(m, id)) &&
        !restoredFrom.near(id).some((m) => covers(m, id))
    );
    const seen = new Map<number, Set<number>>();
    const all: ID[] = [];
    for (const root of roots.length > 0 ? roots : [letter]) {
      const trail = placesOf(root)?.trail ?? [root];
      for (const id of trail) {
        let clocks = seen.get(id.client);
        if (!clocks) {
          clocks = new Set();
          seen.set(id.client, clocks);
        }
        if (clocks.has(id.clock)) continue;
        clocks.add(id.clock);
        all.push(id);
      }
    }
    return all;
  };

  /** Clients whose cut of `letter` (or any copy of it) still stands. */
  const standingCutters = (letter: ID) => {
    const counts = new Map<number, number>();
    if (!hasCuts) return counts;
    for (const id of familyOf(letter)) {
      for (const entry of cuts.near(id)) {
        if (covers(entry, id)) {
          counts.set(entry.value, (counts.get(entry.value) ?? 0) + 1);
        }
      }
      for (const entry of uncuts.near(id)) {
        if (covers(entry, id)) {
          counts.set(entry.value, (counts.get(entry.value) ?? 0) - 1);
        }
      }
    }
    for (const [client, count] of counts) {
      if (count <= 0) counts.delete(client);
    }
    return counts;
  };

  const hasAnyCut = (letter: ID) => hasCuts && standingCutters(letter).size > 0;

  const hasOtherCut = (letter: ID, client: number) => {
    if (!hasCuts) return false;
    for (const cutter of standingCutters(letter).keys()) {
      if (cutter !== client) return true;
    }
    return false;
  };

  const hasCutBy = (letter: ID, client: number) =>
    hasCuts && standingCutters(letter).has(client);

  const liveCopyOf = (letter: ID) =>
    familyOf(letter).find((id) => isLive(doc, id)) ?? null;

  /** How many more edits may move a copy that a crossing left behind. */
  let crossedFor = 0;

  /** The letters of a new move that a crossing edit moved somewhere else. */
  const findCrossed = ({ from, to, length }: Move) => {
    const moved: ID[] = [];
    for (let i = 0; i < length && !isOverworked(); ) {
      const letter = idAt(from, i);
      const copy = idAt(to, i);
      const links = linksFrom(letter);
      let reach = Math.min(length - i, reachOf(letter));
      let crossed: ID | null = null;
      if (links.some((link) => !compareIDs(link, copy))) {
        crossed = letter;
      } else if (crossedFor > 0) {
        // Its author put it back, and someone else may have done so with another copy.
        const origins = ancestorsOf(letter);
        reach = Math.min(reach, ...origins.map(reachOf));
        const origin = origins
          .filter((one) => linksFrom(one).length > 1)
          .at(-1);
        if (origin) crossed = origin;
      }
      if (crossed) {
        for (let k = 0; k < reach; k++) moved.push(idAt(crossed, k));
      }
      i += reach;
    }
    return moved;
  };

  /** The letters of these entries that someone erased, though a copy is still there. */
  const findLeft = (entries: (Move | Mark)[]) => {
    const letters: ID[] = [];
    for (const { from, length } of entries) {
      for (let i = 0; i < length && !isOverworked(); i++) {
        const id = idAt(from, i);
        if (!marked.has(id)) continue;
        const { places } = placesOf(id) ?? { places: [] };
        if (places.some((one) => marked.has(one) && isLive(doc, one))) {
          letters.push(id);
        }
      }
    }
    return letters;
  };

  /**
   * The one copy of a letter that stays, or null when someone erased the letter. Every client has to make
   * the same choice. The last copy in the document stays, which keeps the text in order when several people
   * split one row. A row that undo brought back can be in front of rows it used to follow, so its text stays there.
   */
  const decide = (letter: ID) => {
    const found = placesOf(letter);
    if (!found) {
      return {
        trail: [letter],
        latest: letter,
        keep: null,
        wasErased: false,
        isLost: false,
        extra: [],
      };
    }
    const { places, trail } = found;
    const live = places.filter((id) => isLive(doc, id));
    const back = live.filter(recreated.has);
    const [best] = [back, live, places].filter(({ length }) => length > 0);
    const latest = best!.reduce((a, b) => (compareRows(b, a) > 0 ? b : a));
    const wasErased = places.some(isErased);
    const keep = live.length > 0 && !wasErased ? latest : null;
    return {
      /** Everywhere the letter has been, from the place asked about. */
      trail,
      latest,
      keep,
      /** Someone erased one of the copies, so the others have to go too. */
      wasErased,
      /** Nothing is left of the letter, though nobody erased it. */
      isLost: live.length === 0 && !wasErased,
      /** Other copies, with those that a removed row took along. */
      extra: places.filter((id) => !compareIDs(id, keep)),
    };
  };

  /**
   * How many letters from this one on are in the same item and the same recorded stretches. It has to look at every
   * index that `decide` reads, because `settleRun` gives the whole run the answer of its first letter.
   */
  const reachOf = (id: ID) => {
    const item = getItem(doc.store, id);
    let reach = item.id.clock + item.length - id.clock;
    for (const stretches of [
      movesFrom,
      movesTo,
      restoredFrom,
      homeless,
      recreated,
      marked,
    ]) {
      reach = Math.min(reach, stretches.reach(id));
    }
    const deletes = erased.clients.get(id.client) ?? [];
    const at = countUpTo(deletes, id.clock, ({ clock }) => clock);
    const last = deletes[at - 1];
    const end = last ? last.clock + last.len : 0;
    const next = end > id.clock ? end : (deletes[at]?.clock ?? Infinity);
    return Math.min(reach, next - id.clock);
  };

  type Settled = ReturnType<typeof decide>;
  /** The last stretches that were settled, while nothing changes. */
  let recent: { from: ID; length: number; settled: Settled }[] | null = null;

  const shift = (settled: Settled, by: number): Settled => {
    if (by === 0) return settled;
    const next = (id: ID) => idAt(id, by);
    return {
      ...settled,
      trail: settled.trail.map(next),
      latest: next(settled.latest),
      keep: settled.keep && next(settled.keep),
      extra: settled.extra.map(next),
    };
  };

  /**
   * What became of a letter, and how many letters from it on went the same way side by side. A row can hold thousands
   * of them.
   */
  const settleRun = (letter: ID) => {
    for (const { from, length, settled } of recent ?? []) {
      const by = letter.clock - from.clock;
      if (from.client !== letter.client || by < 0 || by >= length) continue;
      return { settled: shift(settled, by), length: length - by };
    }
    const settled = decide(letter);
    const length = Math.min(...settled.trail.map(reachOf));
    recent?.unshift({ from: letter, length, settled });
    if (recent && recent.length > MAX_RECENT) recent.pop();
    return { settled, length };
  };

  const settle = (letter: ID) =>
    recent ? settleRun(letter).settled : decide(letter);

  const whileUnchanged = <T>(read: () => T) => {
    const outer = recent;
    recent ??= [];
    try {
      return read();
    } finally {
      recent = outer;
    }
  };

  /**
   * Where the letter before this one in its row stays now, or null when it was the first. `isSkipped` leaves out
   * letters by where they stay.
   */
  const findBefore = (letter: ID, isSkipped = (_: ID) => false) => {
    const first = getItem(doc.store, letter);
    if (!(first instanceof Item)) return null;
    let end = letter.clock - first.id.clock;
    for (let item: Item | null = first; item; ) {
      if (textOf(item) !== null || item.deleted) {
        for (let i = end - 1; i >= 0; i--) {
          const before = settle(idAt(item.id, i));
          if (before.keep && !isSkipped(before.keep)) return before;
        }
      } else if (!isTextNode(item)) {
        return null;
      }
      item = item.left;
      end = item?.length ?? 0;
    }
    return null;
  };

  return {
    linksFrom,
    returnsOf,
    originsOf,
    placesOf,
    compareRows,
    isErased,
    hasOtherCut,
    hasCutBy,
    hasAnyCut,
    liveCopyOf,
    wasHomeless: homeless.has,
    isRecreated: recreated.has,

    /** Keeps what a client deleted on purpose. */
    erase(deletes: Transaction['deleteSet'][]) {
      const some = deletes.filter(({ clients }) => clients.size > 0);
      if (some.length > 0) erased = mergeDeleteSets([erased, ...some]);
    },

    /** Whether the letter left its place for good. A repair that only puts it back in order leaves its neighbors. */
    hasLeft: (id: ID) => linksFrom(id).some((link) => !ordered.has(link)),

    /** Whether this letter came from another place. */
    isCopy: movesTo.has,

    /**
     * Whether any of `length` letters from this one on came from a place that is not in `isNear`. A discarded text can
     * claim millions of them.
     */
    hasCopy(first: ID, length: number, isNear: (origin: ID) => boolean) {
      for (let i = 0; i < length; i += movesTo.reach(idAt(first, i))) {
        const letter = idAt(first, i);
        if (movesTo.has(letter) && !originsOf(letter).some(isNear)) return true;
      }
      return false;
    },

    /** Whether undo brought this letter back. */
    isRestored: restoredFrom.has,

    settle,
    settleRun,
    findBefore,

    /** Settles letters faster in `read`, which must not change the document or the log. */
    whileUnchanged,

    /**
     * Reads the entries this transaction added. Returns the letters that crossing edits moved to different places, those
     * that one erased and another moved, those put in another order on purpose, and those put back in order. `erased` has
     * the letters of which nobody has recorded yet that they are. `early` has copies that came before the record that
     * they are copies, as those of a long text do.
     */
    learn(transaction: Transaction) {
      // The repairs of an edit share its limit, since each one can set off the next.
      if (transaction.origin !== REPAIR) work.steps = 0;
      // Nothing of this client's can cross what a document held when it was opened.
      const canCross = transaction.beforeState.size > 0;
      // This client records what it deletes right after it, so its own entry crosses nothing.
      const canErase = canCross && !transaction.local;
      const moved: ID[] = [];
      const erased: ID[] = [];
      const placed: Stretch[] = [];
      const ordered: Stretch[] = [];
      const early: Stretch[] = [];
      const entries = readNewEntries(transaction);
      if (crossedFor > 0) crossedFor--;
      for (const entry of entries) {
        // Before the entry is added, since a letter that has one no longer counts as erased.
        if (canErase && (entry.kind === 'move' || entry.kind === 'homeless')) {
          for (const id of findErased(entry, transaction)) {
            erased.push(id);
            mark(id);
          }
        }
        if (canCross && 'to' in entry && entry.kind !== 'returned') {
          for (const id of findCrossed(entry)) moved.push(id);
          if (moved.length > 0) crossedFor = CROSSED_EDITS;
        }
        if (
          entry.kind === 'move' &&
          entry.to.clock <
            (transaction.beforeState.get(entry.to.client) ?? 0) &&
          !movesTo.has(entry.to)
        ) {
          early.push({ from: entry.to, length: entry.length });
        }
        if (entry.kind === 'placed') placed.push(entry);
        if (entry.kind === 'ordered') ordered.push(entry);
        add(entry);
      }
      const deleted = canCross && hasMarks ? findLeft(entries) : [];
      return isOverworked()
        ? { moved: [], deleted: [], erased: [], placed, ordered, early }
        : { moved, deleted, erased, placed, ordered, early };
    },
  };
}

export type MoveIndex = ReturnType<typeof createMoveIndex>;
