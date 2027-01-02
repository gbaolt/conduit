import { expect, it } from 'vitest';
import {
  ContentDeleted,
  Doc,
  getItem,
  Item,
  type Transaction,
  UndoManager,
  XmlText,
  type YTextEvent,
} from 'yjs';

import {
  addToClosed,
  changeOrigin,
  forgetPositions,
  keepAttributes,
  keepContent,
  keepUndoSteps,
  markRedone,
  putInsertsFirst,
} from '../canvas-yjs-internals';

const UNTRACKED = 'untracked';

function openText() {
  const doc = new Doc();
  const text = doc.get('root', XmlText);
  return { doc, text };
}

const undoFor = (text: XmlText) => new UndoManager(text, { captureTimeout: 0 });

const itemsOf = (text: XmlText) => {
  const items: Item[] = [];
  for (let item = text._start; item; item = item.right) items.push(item);
  return items;
};

it('adds to a closed transaction, for observers and for undo', () => {
  const { doc, text } = openText();
  const undoManager = undoFor(text);
  const deltas: unknown[] = [];
  text.observe((event) => deltas.push(event.delta));
  let updates = 0;
  doc.on('update', () => updates++);
  doc.once('beforeObserverCalls', (transaction: Transaction) => {
    addToClosed(doc, transaction, () => text.insert(1, 'b'));
  });

  text.insert(0, 'a');

  expect(deltas).toEqual([[{ insert: 'ab' }]]);
  expect(updates).toBe(1);
  undoManager.undo();
  expect(text.toString()).toBe('');
});

it('does not bring back an item that is marked as redone', () => {
  const { doc, text } = openText();
  doc.transact(() => text.insert(0, 'a'), UNTRACKED);
  const undoManager = undoFor(text);
  const [deleted] = itemsOf(text);
  text.delete(0, 1);
  doc.transact(() => text.insert(0, 'z'), UNTRACKED);
  markRedone(deleted!, itemsOf(text).find((item) => !item.deleted)!.id);

  undoManager.undo();

  expect(text.toString()).toBe('z');
});

it('undoes the item that an inserted one was redone as', () => {
  const { doc, text } = openText();
  const undoManager = undoFor(text);
  text.insert(0, 'a');
  const [typed] = itemsOf(text);
  doc.transact(() => {
    text.delete(0, 1);
    text.insert(0, 'z');
  }, UNTRACKED);
  markRedone(typed!, itemsOf(text).find((item) => !item.deleted)!.id);

  undoManager.undo();

  expect(text.toString()).toBe('');
});

it.each([true, false])('keeps deleted text only when told to: %s', (isKept) => {
  const { doc, text } = openText();
  const row = new XmlText();
  text.insertEmbed(0, row);
  row.insert(0, 'a');
  const letter = row._start!;

  doc.transact(() => {
    text.delete(0, 1);
    if (isKept) keepContent(letter);
  });

  expect(letter.deleted).toBe(true);
  expect(getItem(doc.store, letter.id) === letter).toBe(isKept);
  expect(getItem(doc.store, row._item!.id).constructor).toBe(Item);
  expect(row._item!.content instanceof ContentDeleted).toBe(!isKept);
});

it.each([true, false])(
  'keeps the attributes of a deleted row only when told to: %s',
  (isKept) => {
    const { doc, text } = openText();
    const row = new XmlText();
    text.insertEmbed(0, row);
    row.setAttribute('__type', 'heading');
    const { id } = row._map.get('__type')!;

    doc.transact(() => {
      if (isKept) {
        keepAttributes(row);
        keepContent(row._item);
      }
      text.delete(0, 1);
    }, UNTRACKED);

    const struct = getItem(doc.store, id);
    const value = struct instanceof Item && struct.content.getContent()[0];
    expect(value === 'heading').toBe(isKept);
  }
);

it('keeps the row of an undo step that the emptied redo stack held too', () => {
  const { doc, text } = openText();
  const undoManager = undoFor(text);
  keepUndoSteps(undoManager);
  const row = new XmlText();
  doc.transact(() => {
    text.insertEmbed(0, row);
    row.insert(0, 'ab');
  }, UNTRACKED);
  row.delete(1, 1);
  row.insert(1, 'c');
  undoManager.undo();
  text.insert(1, 'z');
  expect(undoManager.redoStack).toHaveLength(0);

  doc.transact(() => text.delete(0, 1), UNTRACKED);

  expect(row._item!.content instanceof ContentDeleted).toBe(false);
});

it('finds the right place after an item was deleted behind the back of its row', () => {
  const { doc, text } = openText();
  // Typed back to front, so that Yjs keeps them as separate items.
  text.insert(0, 'cccc');
  text.insert(0, 'bbbb');
  text.insert(0, 'aaaa');
  text.insert(12, 'd');

  doc.transact((transaction) => {
    text._start!.delete(transaction);
    forgetPositions(text);
  });
  text.insert(6, 'X');

  expect(text.toString()).toBe('bbbbccXccd');
});

it('hides an edit from an undo manager that listens later', () => {
  const { doc, text } = openText();
  let isHidden = false;
  doc.on('afterTransaction', (transaction: Transaction) => {
    if (isHidden) changeOrigin(transaction, UNTRACKED);
  });
  const undoManager = undoFor(text);
  text.insert(0, 'a');
  undoManager.undo();

  isHidden = true;
  text.insert(0, 'b');

  expect(undoManager.undoStack).toHaveLength(0);
  expect(undoManager.redoStack).toHaveLength(1);
});

it('changes the order of a delta for everyone who reads it later', () => {
  const { doc, text } = openText();
  text.insert(0, 'a');
  const read: unknown[] = [];
  const readDelta = ({ delta }: YTextEvent) => read.push([...delta]);
  text.observe(readDelta);
  text.observe(putInsertsFirst);
  text.observe((event) => readDelta(event));

  doc.transact(() => {
    text.insert(1, 'b');
    text.delete(0, 1);
  });

  expect(read).toEqual([
    [{ delete: 1 }, { insert: 'b' }],
    [{ insert: 'b' }, { delete: 1 }],
  ]);
});
