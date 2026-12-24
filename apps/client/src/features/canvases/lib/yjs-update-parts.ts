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
 * arrives, others see some new text next to the old one, and nothing is lost. Null when a part would still be too
 * large.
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
      if (nodes.length === 0 || i > 0 || startsNode(struct)) {
        nodes.push({ clock, count: 0, size: 0, items: [] });
      }
      const node = nodes.at(-1)!;
      node.count++;
      node.size += bytes.byteLength;
      node.items.push(bytes);
    });
  }

  const parts: Part[] = [];
  for (const node of nodes) {
    if (node.size > room) return null;
    const last = parts.at(-1);
    if (!last || last.size + node.size > room) {
      parts.push(node);
      continue;
    }
    last.count += node.count;
    last.size += node.size;
    for (const item of node.items) last.items.push(item);
  }

  const encoded = parts.map(({ clock, count, size, items }) => {
    const header = encodeNumbers([1, count, client, clock]);
    const bytes = new Uint8Array(header.length + size + 1);
    bytes.set(header);
    let at = header.length;
    for (const item of items) {
      bytes.set(item, at);
      at += item.byteLength;
    }
    // The last byte stays zero, for no deletions.
    return bytes;
  });
  if (ds.clients.size === 0) return encoded;
  const deletions = encodeDeletions(ds);
  return deletions.byteLength > maxBytes ? null : [...encoded, deletions];
}
