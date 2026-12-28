/** An update that says which edits it holds, in place of Yjs's bytes. */
export type Update = Uint8Array & { edits: number[] };

type Listen = (
  type: 'update',
  run: (update: Update, origin: string) => void
) => void;

export type Doc = { on: Listen; off: Listen };

export const update = (byteLength: number, edits: number[]) =>
  ({ byteLength, edits }) as Update;

export const mergeUpdates = (updates: Uint8Array[]): Uint8Array =>
  update(
    updates.reduce((size, { byteLength }) => size + byteLength, 0),
    (updates as Update[]).flatMap(({ edits }) => edits)
  );
