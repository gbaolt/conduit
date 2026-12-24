import {
  ContentType,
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

/** Whether a row or a text node starts here. A cut anywhere else could leave a text node without its letters. */
const startsNode = (struct: unknown) =>
  struct instanceof Item &&
  struct.content instanceof ContentType &&
  (struct.content.type instanceof XmlText ||
    struct.content.type instanceof YMap);

/**
 * Cuts an update of one client into smaller ones, to apply in order. The deletions come last. If the rest never
 * arrives, others see some new rows next to the old ones, and nothing is lost. Null when a part would still be too
 * large, as with one text of that size.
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
  const nodes: Part[] = [];
  for (const struct of structs) {
    if (struct.id.client !== client) return null;
    const encoder = new UpdateEncoderV1();
    struct.write(encoder, 0);
    const item = encoder.toUint8Array();
    if (nodes.length === 0 || startsNode(struct)) {
      nodes.push({ clock: struct.id.clock, count: 0, size: 0, items: [] });
    }
    const node = nodes.at(-1)!;
    node.count++;
    node.size += item.byteLength;
    node.items.push(item);
  }

  const parts: Part[] = [];
  const room = maxBytes - HEADER_BYTES;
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
