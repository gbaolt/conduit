// Stands in for `yjs-update-parts.ts`, whose own tests cover the bytes. Every edit here has two halves, so it cuts
// between them.
import { type Update, update } from './stand-ins/yjs';

export const splitUpdate = (whole: Uint8Array): Uint8Array[] | null => {
  const { byteLength, edits } = whole as Update;
  if (edits.length !== 2) return null;
  return edits.map((half) => update(byteLength / 2, [half]));
};
