import {
  ContentString,
  ContentType,
  createID,
  createSnapshot,
  decodeUpdate,
  encodeSnapshot,
  Item,
  Map as YMap,
  type Transaction,
  UpdateEncoderV1,
  XmlText,
} from 'yjs';

import { holdsEntries } from './canvas-move-log';

type Deletions = Transaction['deleteSet'];

/** The most that the counts and ids in front of the items take. */
const HEADER_BYTES = 32;

function encodeNumbers(numbers: number[]) {
  const bytes: number[] = [];
  for (let rest of numbers) {
    for (; rest > 127; rest = Math.floor(rest / 128)) {
      bytes.push(128 + (rest % 128));
    }
    bytes.push(rest);
  }
  return bytes;
}

/**
 * An update that only deletes. Yjs exports no way to encode one, but it encodes a snapshot as a delete set and
 * then a state, which is one zero byte when empty. An update is its new items, one zero byte for none, and then
 * a delete set.
 */
export function encodeDeletions(deletions: Deletions) {
  const snapshot = encodeSnapshot(createSnapshot(deletions, new Map()));
  return Uint8Array.from([0, ...snapshot.subarray(0, -1)]);
}

/**
 * Cuts a text, or a list of values, into items of at most `maxBytes`. Each one after the first follows the last
 * letter of the one before it, as if it was typed there. A single value can stay larger.
 */
function* cutItem(
  item: Item,
  maxBytes: number
): Generator<{ item: Item; bytes: Uint8Array }> {
  const encoder = new UpdateEncoderV1();
  item.write(encoder, 0);
  const bytes = encoder.toUint8Array();
  const { id, content } = item;
  let half = Math.floor(item.length / 2);
  // Yjs replaces both halves of a surrogate pair that is cut.
  if (
    content instanceof ContentString &&
    /[\uD800-\uDBFF]/.test(content.str[half - 1] ?? '')
  )
    half--;
  if (bytes.byteLength <= maxBytes || half === 0 || !item.countable) {
    yield { item, bytes };
    return;
  }
  const rest = new Item(
    createID(id.client, id.clock + half),
    null,
    createID(id.client, id.clock + half - 1),
    null,
    item.rightOrigin,
    item.parent,
    item.parentSub,
    content.splice(half)
  );
  item.length = half;
  yield* cutItem(item, maxBytes);
  yield* cutItem(rest, maxBytes);
}

/** Whether a row or a text node starts here. A cut in front of its first letters would leave it without any. */
const startsNode = (struct: unknown) =>
  struct instanceof Item &&
  struct.content instanceof ContentType &&
  (struct.content.type instanceof XmlText ||
    struct.content.type instanceof YMap);

/**
 * Cuts an update of one client into smaller ones, to apply in order. The deletions come last. If the rest never
 * arrives, others see some new text next to the old one, and nothing is lost. The record of what moved goes with the
 * deletions, since only the two together tell a move from a deletion. Null when a part would still be too large.
 */
export function splitUpdate(update: Uint8Array, maxBytes: number) {
  const { structs, ds } = decodeUpdate(update);
  const client = structs[0]?.id.client;
  if (client === undefined) return null;

  type Part = {
    clock: number;
    count: number;
    size: number;
    items: Uint8Array[];
  };
  const room = maxBytes - HEADER_BYTES;
  const nodes: Part[] = [];
  /** The first part of the record of what moved. */
  let record = -1;
  for (const struct of structs) {
    if (struct.id.client !== client) return null;
    const pieces: { clock: number; bytes: Uint8Array }[] = [];
    if (struct instanceof Item) {
      // Half the room leaves the other half for the text node in front of the first letters.
      for (const { item, bytes } of cutItem(struct, room / 2)) {
        pieces.push({ clock: item.id.clock, bytes });
      }
    } else {
      const encoder = new UpdateEncoderV1();
      struct.write(encoder, 0);
      pieces.push({ clock: struct.id.clock, bytes: encoder.toUint8Array() });
    }
    pieces.forEach(({ clock, bytes }, i) => {
      const startsRecord =
        record < 0 && struct instanceof Item && holdsEntries(struct);
      if (startsRecord) record = nodes.length;
      if (nodes.length === 0 || i > 0 || startsRecord || startsNode(struct)) {
        nodes.push({ clock, count: 0, size: 0, items: [] });
      }
      const node = nodes.at(-1)!;
      node.count++;
      node.size += bytes.byteLength;
      node.items.push(bytes);
    });
  }

  // One byte for none, like the rest of an update without deletions.
  const deletions = encodeDeletions(ds).subarray(1);
  const parts: Part[] = [];
  nodes.forEach((node, i) => {
    const last = parts.at(-1);
    // The record starts a part of its own when the rest of it and the deletions do not fit in this one.
    const rest = i === record ? nodes.slice(i) : [node];
    const size = rest.reduce((sum, one) => sum + one.size, 0);
    const needed = i === record ? size + deletions.byteLength : size;
    if (!last || last.size + needed > room) {
      parts.push(node);
      return;
    }
    last.count += node.count;
    last.size += node.size;
    for (const item of node.items) last.items.push(item);
  });
  if (parts.some(({ size }) => size > room)) return null;

  const encode = ({ clock, count, size, items }: Part, deleted: Uint8Array) => {
    const header = encodeNumbers([1, count, client, clock]);
    const bytes = new Uint8Array(header.length + size + deleted.byteLength);
    bytes.set(header);
    let at = header.length;
    for (const item of items) {
      bytes.set(item, at);
      at += item.byteLength;
    }
    bytes.set(deleted, at);
    return bytes;
  };
  const none = new Uint8Array(1);
  const last = parts.at(-1)!;
  if (last.size + deletions.byteLength <= room) {
    return parts.map((part) => encode(part, part === last ? deletions : none));
  }
  if (deletions.byteLength >= maxBytes) return null;
  return [
    ...parts.map((part) => encode(part, none)),
    Uint8Array.from([0, ...deletions]),
  ];
}
