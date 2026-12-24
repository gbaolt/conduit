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
  type Homeless,
  type Move,
  readNewEntries,
  REPAIR,
} from './canvas-move-log';
import { createRowOrder } from './canvas-row-order';
import { idAt, isLive, isTextNode, rowOf, textOf } from './canvas-text-rows';

/** Letters looked at since the last edit. */
type Work = { steps: number };

/**
 * The most letters to look at for one edit and its repairs, about a second of work. Two people who split the same
 * row of 100,000 letters need half of it. A log made to lead in circles would need billions. Past the limit the
 * crossings of that edit stay as Yjs merged them.
 */
const MAX_STEPS = 2_000_000;

type Listed<T> = { start: number; length: number; value: T };

const covers = ({ start, length }: Listed<unknown>, { clock }: ID) =>
  clock >= start && clock < start + length;

/**
 * Finds the stretches that hold one letter without reading all of them. A stretch is listed under spans of
 * clocks at least as long as itself, so it is in two lists at most, whatever length it claims.
 */
function createStretchIndex<T>(work: Work) {
  type Level = { size: number; spans: Map<number, Listed<T>[]> };
  const clients = new Map<number, Level[]>();
  return {
    add({ client, clock: start }: ID, length: number, value: T) {
      const size = 2 ** Math.ceil(Math.log2(length));
      const levels = clients.get(client) ?? [];
      clients.set(client, levels);
      let level = levels.find((one) => one.size === size);
      if (!level) levels.push((level = { size, spans: new Map() }));
      const { spans } = level;
      const last = Math.floor((start + length - 1) / size);
      for (let span = Math.floor(start / size); span <= last; span++) {
        const listed = spans.get(span);
        if (listed) listed.push({ start, length, value });
        else spans.set(span, [{ start, length, value }]);
      }
    },
    /** The stretches listed for a letter. `covers` tells which of them hold it. */
    near({ client, clock }: ID) {
      let near: Listed<T>[] | undefined;
      work.steps++;
      for (const { size, spans } of clients.get(client) ?? []) {
        const listed = spans.get(Math.floor(clock / size));
        if (!listed) continue;
        work.steps += listed.length;
        near = near ? near.concat(listed) : listed;
      }
      return near ?? [];
    },
  };
}

/** Every recorded move, and what became of a letter because of them. */
export function createMoveIndex(doc: Doc) {
  const work: Work = { steps: 0 };
  const isOverworked = () => work.steps > MAX_STEPS;
  const known: Move[] = [];
  const movesFrom = createStretchIndex<ID>(work);
  const movesTo = createStretchIndex<ID>(work);
  const homeless = createStretchIndex<null>(work);
  /** Letters that came back together with their row. */
  const recreated = createStretchIndex<null>(work);
  const compareRows = createRowOrder(doc);
  let erased = createDeleteSet();

  const linksFrom = (id: ID) => {
    const links: ID[] = [];
    for (const move of movesFrom.near(id)) {
      if (covers(move, id)) links.push(idAt(move.value, id.clock - move.start));
    }
    return links;
  };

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

  const wasHomeless = (id: ID) =>
    homeless.near(id).some((letters) => covers(letters, id));

  const isRecreated = (id: ID) =>
    recreated.near(id).some((letters) => covers(letters, id));

  /** Someone deleted the letter itself, rather than moving it or replacing the row around it. */
  const isErased = (id: ID) =>
    isDeleted(erased, id) && linksFrom(id).length === 0 && !wasHomeless(id);

  const add = (entry: Move | Homeless) => {
    const { from, length } = entry;
    if (entry.kind === 'homeless') {
      homeless.add(from, length, null);
      return;
    }
    known.push(entry);
    movesFrom.add(from, length, entry.to);
    // What undo brought back stays where it was, so it goes along with its neighbors as typed letters do.
    if (entry.kind === 'move') movesTo.add(entry.to, length, from);
    else if (rowOf(doc, from) !== rowOf(doc, entry.to)) {
      recreated.add(entry.to, length, null);
    }
  };

  /** The letters of a new move that a crossing edit moved somewhere else, and the copies of those it deleted. */
  const findCrossed = (
    { kind, from, to, length }: Move,
    { deleteSet }: Transaction
  ) => {
    const moved: ID[] = [];
    const deleted: ID[] = [];
    for (let i = 0; i < length && !isOverworked(); i++) {
      const letter = idAt(from, i);
      const copy = idAt(to, i);
      const links = linksFrom(letter);
      if (links.some((link) => !compareIDs(link, copy))) {
        moved.push(letter);
      } else if (
        kind === 'move' &&
        links.length === 0 &&
        isErased(letter) &&
        !isDeleted(deleteSet, letter)
      ) {
        // The move itself deletes `letter`. A deletion from before it is someone else's.
        deleted.push(copy);
      }
    }
    return { moved, deleted };
  };

  /** Every place a letter was at before, the last one first. */
  const originsOf = (letter: ID) => {
    const origins: ID[] = [];
    const seen = new Set([`${letter.client}:${letter.clock}`]);
    const rest = [letter];
    for (let id = rest.shift(); id && !isOverworked(); id = rest.shift()) {
      for (const move of movesTo.near(id)) {
        if (!covers(move, id)) continue;
        const origin = idAt(move.value, id.clock - move.start);
        const key = `${origin.client}:${origin.clock}`;
        if (seen.has(key)) continue;
        seen.add(key);
        origins.push(origin);
        rest.push(origin);
      }
    }
    return origins;
  };

  /**
   * The one copy of a letter that stays, or null when someone erased the letter. Every client has to make
   * the same choice. The last copy in the document stays, which keeps the text in order when several people
   * split one row. A row that undo brought back can be in front of rows it used to follow, so its text stays there.
   */
  const settle = (letter: ID) => {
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
    const back = live.filter(isRecreated);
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
    originsOf,
    placesOf,
    compareRows,
    isErased,
    wasHomeless,
    isRecreated,

    /** Keeps what a client deleted on purpose. */
    erase(deletes: Transaction['deleteSet'][]) {
      const some = deletes.filter(({ clients }) => clients.size > 0);
      if (some.length > 0) erased = mergeDeleteSets([erased, ...some]);
    },

    /** Whether this letter came from another place. */
    isCopy: (id: ID) => movesTo.near(id).some((move) => covers(move, id)),

    settle,
    findBefore,

    /** Reads the entries this transaction added. Returns the letters that a crossing edit also touched. */
    learn(transaction: Transaction) {
      // The repairs of an edit share its limit, since each one can set off the next.
      if (transaction.origin !== REPAIR) work.steps = 0;
      // Nothing of this client's can cross what a document held when it was opened.
      const canCross = transaction.beforeState.size > 0;
      const moved: ID[] = [];
      const deleted: ID[] = [];
      for (const entry of readNewEntries(transaction)) {
        // Before the move is added, since a letter that has a link no longer counts as erased.
        if (canCross && entry.kind !== 'homeless') {
          const crossed = findCrossed(entry, transaction);
          for (const id of crossed.moved) moved.push(id);
          for (const id of crossed.deleted) deleted.push(id);
        }
        add(entry);
      }
      return isOverworked() ? { moved: [], deleted: [] } : { moved, deleted };
    },
  };
}

export type MoveIndex = ReturnType<typeof createMoveIndex>;
