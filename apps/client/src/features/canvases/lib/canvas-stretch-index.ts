import type { ID } from 'yjs';

/** Letters looked at since the last edit. */
export type Work = { steps: number };

type Listed<T> = { start: number; length: number; value: T };

export const covers = ({ start, length }: Listed<unknown>, { clock }: ID) =>
  clock >= start && clock < start + length;

/** How many of these entries, sorted by `read`, are at most `limit`. */
export function countUpTo<T>(
  sorted: T[],
  limit: number,
  read: (entry: T) => number
) {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (read(sorted[middle]!) <= limit) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Where the stretches of each client start and end, in order. */
function createBounds() {
  const bounds = new Map<number, number[]>();
  return {
    add({ client, clock: start }: ID, length: number) {
      const sorted = bounds.get(client) ?? [];
      bounds.set(client, sorted);
      for (const bound of [start, start + length]) {
        const at = countUpTo(sorted, bound, Number);
        if (sorted[at - 1] !== bound) sorted.splice(at, 0, bound);
      }
    },
    /** How many letters there are from this one to the next bound. */
    reach({ client, clock }: ID) {
      const sorted = bounds.get(client) ?? [];
      return (sorted[countUpTo(sorted, clock, Number)] ?? Infinity) - clock;
    },
  };
}

/**
 * Finds the stretches that hold one letter without reading all of them. A stretch is listed under spans of
 * clocks at least as long as itself, so it is in two lists at most, whatever length it claims.
 */
export function createStretchIndex<T>(work: Work) {
  type Level = { size: number; spans: Map<number, Listed<T>[]> };
  const clients = new Map<number, Level[]>();
  const bounds = createBounds();
  /** The stretches listed for a letter. `covers` tells which of them hold it. */
  const near = ({ client, clock }: ID) => {
    let found: Listed<T>[] | undefined;
    work.steps++;
    for (const { size, spans } of clients.get(client) ?? []) {
      const listed = spans.get(Math.floor(clock / size));
      if (!listed) continue;
      work.steps += listed.length;
      found = found ? found.concat(listed) : listed;
    }
    return found ?? [];
  };
  /** The lists of a client for stretches up to this long. */
  const levelFor = (client: number, length: number) => {
    const size = 2 ** Math.ceil(Math.log2(length));
    const levels = clients.get(client) ?? [];
    clients.set(client, levels);
    let level = levels.find((one) => one.size === size);
    if (!level) levels.push((level = { size, spans: new Map() }));
    return level;
  };
  return {
    near,
    has: (id: ID) => near(id).some((one) => covers(one, id)),
    add(from: ID, length: number, value: T) {
      bounds.add(from, length);
      const { size, spans } = levelFor(from.client, length);
      const start = from.clock;
      const last = Math.floor((start + length - 1) / size);
      for (let span = Math.floor(start / size); span <= last; span++) {
        const listed = spans.get(span);
        if (listed) listed.push({ start, length, value });
        else spans.set(span, [{ start, length, value }]);
      }
    },
    /** How many letters from this one on are in the same stretches. */
    reach: bounds.reach,
  };
}
