import { type ID, Item, iterateDeletedStructs, type Transaction } from 'yjs';

import { toMoves } from './canvas-move-log';
import { idAt, insertedBy, textOf } from './canvas-text-rows';

/** Each stretch of text this transaction deleted, as its items in document order. */
function deletedRuns(transaction: Transaction) {
  const deleted = new Set<Item>();
  iterateDeletedStructs(transaction, transaction.deleteSet, (struct) => {
    if (struct instanceof Item && textOf(struct) !== null) deleted.add(struct);
  });
  // Letters deleted earlier can still sit between two items of one stretch.
  const beside = (item: Item, side: 'left' | 'right') => {
    let next = item[side];
    while (next?.deleted && !deleted.has(next)) next = next[side];
    return next && deleted.has(next) ? next : null;
  };
  const runs: { letters: ID[]; text: string; end: number }[] = [];
  for (const start of deleted) {
    if (beside(start, 'left')) continue;
    const letters: ID[] = [];
    let text = '';
    for (let item: Item | null = start; item; item = beside(item, 'right')) {
      text += textOf(item);
      for (let i = 0; i < item.length; i++) letters.push(idAt(item.id, i));
    }
    runs.push({ letters, text, end: text.length });
  }
  return runs;
}

/**
 * A letter typed at the edge of a text node can make Lexical write the whole node again. The new text is then the
 * old one with letters typed into it. Returns the offset where they start, or -1.
 */
function findTyped(old: string, text: string) {
  if (old === '' || old.length >= text.length) return -1;
  let head = 0;
  for (const character of old) {
    if (!text.startsWith(character, head)) break;
    head += character.length;
  }
  return text.endsWith(old.slice(head)) ? head : -1;
}

/** Splitting or joining rows deletes text in one place and types it again in another. */
export function findMoves(transaction: Transaction) {
  if (transaction.deleteSet.clients.size === 0) return [];
  const inserted = insertedBy(transaction.doc.clientID, transaction).filter(
    (item) => !item.deleted && textOf(item) !== null
  );
  if (inserted.length === 0) return [];
  const runs = deletedRuns(transaction);
  const links: [ID, ID][] = [];
  // One stretch can become several nodes. Matching from the end leaves out a selection that Enter replaced.
  for (const item of inserted.reverse()) {
    const text = textOf(item)!;
    const find = ({ text: run, end }: (typeof runs)[number]) =>
      end < text.length ? -1 : run.lastIndexOf(text, end - text.length);
    const run =
      runs.find(({ text: run, end }) => run.slice(0, end).endsWith(text)) ??
      runs.find((one) => find(one) !== -1);
    if (run) {
      run.end = find(run);
      for (let i = item.length - 1; i >= 0; i--) {
        links.push([run.letters[run.end + i]!, idAt(item.id, i)]);
      }
      continue;
    }
    for (const run of runs) {
      const typed = findTyped(run.text.slice(0, run.end), text);
      if (typed === -1) continue;
      const count = text.length - run.end;
      for (let i = run.end - 1; i >= 0; i--) {
        const to = i < typed ? i : i + count;
        links.push([run.letters[i]!, idAt(item.id, to)]);
      }
      run.end = 0;
      break;
    }
  }
  return toMoves(links.reverse());
}
