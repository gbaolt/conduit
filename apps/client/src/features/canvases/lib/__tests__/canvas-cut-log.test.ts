import { expect, it } from 'vitest';
import { createID, Doc, type ID, UndoManager, XmlText } from 'yjs';

import { createMoveIndex } from '../canvas-move-index';

const CLIENT = 7;

/** A document with these letters and cuts, and an index that has read them. */
function openCuts(letters: number, records: unknown[], moves: unknown[] = []) {
  const doc = new Doc();
  doc.clientID = CLIENT;
  const index = createMoveIndex(doc);
  doc.on('beforeObserverCalls', (transaction) => index.learn(transaction));
  doc.get('root', XmlText).insert(0, 'a'.repeat(letters));
  doc.getArray('moves').push(moves);
  const cuts = doc.getArray('cuts');
  const undoManager = new UndoManager(cuts);
  cuts.push(records);
  const isCut = (clock: number) => index.isCut(createID(CLIENT, clock));
  return { index, undoManager, isCut };
}

it('tells a cut that stands from one that was taken back and from none', () => {
  const { undoManager, isCut } = openCuts(10, [[CLIENT, 2, 3]]);
  expect([1, 2, 4, 5].map(isCut)).toEqual([null, true, true, null]);
  undoManager.undo();
  expect([1, 2, 4, 5].map(isCut)).toEqual([null, false, false, null]);
});

it('counts a cut for every copy of a letter', () => {
  const moves = [
    ['move', CLIENT, 0, CLIENT, 5, 2],
    ['restored', CLIENT, 5, CLIENT, 8, 1],
  ];
  const { isCut } = openCuts(10, [[CLIENT, 5, 1]], moves);
  expect([0, 1, 5, 6, 8].map(isCut)).toEqual([true, null, true, null, true]);
});

it('leaves out the cuts that are asked to be ignored', () => {
  const { index } = openCuts(10, [[CLIENT, 2, 1]]);
  const isOwn = ({ client }: ID) => client === CLIENT;
  expect(index.isCut(createID(CLIENT, 2), isOwn)).toBe(false);
});

it('ignores a record that does not name letters and reads the ones after it', () => {
  const { isCut } = openCuts(10, [
    'cut',
    [CLIENT, 0],
    [CLIENT, 0, 1, 1],
    [CLIENT, -1, 2],
    [CLIENT, 0.5, 1],
    [CLIENT, 0, 0],
    [CLIENT, 5, 1_000_000],
    [8, 0, 1],
    [CLIENT, 3, 1],
  ]);
  expect([0, 1, 3, 5].map(isCut)).toEqual([null, null, true, null]);
});
