import type { LibraryCursor } from './room-library.repository';

const SEPARATOR = '|';

/** An opaque cursor: base64url of `<createdAt ISO>|<sortId>`. */
export function encodeLibraryCursor({ at, id }: LibraryCursor) {
  return Buffer.from(`${at.toISOString()}${SEPARATOR}${id}`).toString(
    'base64url'
  );
}

/** Null for a cursor that is not one of ours, which starts the list from the first page. */
export function decodeLibraryCursor(cursor: string): LibraryCursor | null {
  const text = Buffer.from(cursor, 'base64url').toString();
  const split = text.indexOf(SEPARATOR);
  if (split < 0) return null;
  const at = new Date(text.slice(0, split));
  const id = text.slice(split + 1);
  if (Number.isNaN(at.getTime()) || !id) return null;
  // Rejects text that only decodes by accident, such as a lenient base64url read of a plain word.
  return encodeLibraryCursor({ at, id }) === cursor ? { at, id } : null;
}
