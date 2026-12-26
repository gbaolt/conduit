import {
  type ID,
  Item,
  iterateDeletedStructs,
  type Transaction,
  XmlText,
} from 'yjs';

import { toMoves } from './canvas-move-log';
import { idAt, insertedBy, textOf } from './canvas-text-rows';

function deletedText(transaction: Transaction) {
  const deleted = new Set<Item>();
  iterateDeletedStructs(transaction, transaction.deleteSet, (struct) => {
    if (struct instanceof Item && textOf(struct) !== null) deleted.add(struct);
  });
  return deleted;
}

/** Each stretch of deleted text, as its items in document order. */
function runsOf(deleted: Set<Item>) {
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

const lettersOf = (items: Item[]) => ({
  ids: items.flatMap(({ id, length }) =>
    Array.from({ length }, (_, i) => idAt(id, i))
  ),
  text: items.map(textOf).join(''),
});

/** Links the letters of an old text to those of the new one, as long as one only adds letters to the other. */
function align(from: Item[], to: Item[]) {
  const [old, next] = [lettersOf(from), lettersOf(to)];
  const shorter = Math.min(old.text.length, next.text.length);
  const links: [ID, ID][] = [];
  let start = 0;
  while (start < shorter && old.text[start] === next.text[start]) {
    links.push([old.ids[start]!, next.ids[start]!]);
    start++;
  }
  let [oldEnd, nextEnd] = [old.text.length, next.text.length];
  const tail: [ID, ID][] = [];
  while (
    oldEnd > start &&
    nextEnd > start &&
    old.text[oldEnd - 1] === next.text[nextEnd - 1]
  ) {
    tail.push([old.ids[--oldEnd]!, next.ids[--nextEnd]!]);
  }
  // An indent adds letters in several places at once.
  const between: [ID, ID][] = [];
  const isLonger = nextEnd > oldEnd;
  for (let i = start, k = start; i < oldEnd && k < nextEnd; ) {
    const isSame = old.text[i] === next.text[k];
    if (isSame) between.push([old.ids[i]!, next.ids[k]!]);
    if (isSame || !isLonger) i++;
    if (isSame || isLonger) k++;
  }
  const isWhole = between.length === Math.min(oldEnd, nextEnd) - start;
  return [...links, ...(isWhole ? between : []), ...tail.reverse()];
}

/**
 * The highlighter writes a stretch of code again when its colors change, together with the letter that changed them.
 * Its short tokens repeat, so matching them one by one would link letters to the wrong place. Takes the text it links
 * out of both sets.
 */
function linkCode(deleted: Set<Item>, inserted: Set<Item>) {
  const links: [ID, ID][] = [];
  for (const block of new Set([...inserted].map(({ parent }) => parent))) {
    if (!(block instanceof XmlText)) continue;
    if (block.getAttribute('__type') !== 'code-block') continue;
    const [from, to]: [Item[], Item[]] = [[], []];
    for (let item = block._start; item; item = item.right) {
      if (deleted.has(item)) from.push(item);
      if (inserted.has(item)) to.push(item);
    }
    if (from.length === 0) continue;
    links.push(...align(from, to));
    for (const item of from) deleted.delete(item);
    for (const item of to) inserted.delete(item);
  }
  return links;
}

/** Splitting or joining rows deletes text in one place and types it again in another. */
export function findMoves(transaction: Transaction) {
  if (transaction.deleteSet.clients.size === 0) return [];
  const inserted = new Set(
    insertedBy(transaction.doc.clientID, transaction).filter(
      (item) => !item.deleted && textOf(item) !== null
    )
  );
  if (inserted.size === 0) return [];
  const deleted = deletedText(transaction);
  const rewritten = linkCode(deleted, inserted);
  const runs = runsOf(deleted);
  const links: [ID, ID][] = [];
  // One stretch can become several nodes. Matching from the end leaves out a selection that Enter replaced.
  for (const item of [...inserted].reverse()) {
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
  return toMoves([...rewritten, ...links.reverse()]);
}
