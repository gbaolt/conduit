import { expect, it } from 'vitest';
import {
  applyUpdate,
  createID,
  Doc,
  encodeStateAsUpdate,
  GC,
  XmlElement,
  XmlText,
} from 'yjs';

import { createMoveIndex } from '../canvas-move-index';
import {
  encodeEntry,
  logOf,
  readNewEntries,
  readNewNotes,
} from '../canvas-move-log';

const CLIENT = 7;

/** A move as the document stores it. */
const move = (from: number, to: number, length: number) => [
  'move',
  CLIENT,
  from,
  CLIENT,
  to,
  length,
];

/** A document with these letters and moves, and an index that has read them. */
function openLog(letters: number, records: unknown[]) {
  const doc = new Doc();
  doc.clientID = CLIENT;
  const index = createMoveIndex(doc);
  doc.on('beforeObserverCalls', (transaction) => index.learn(transaction));
  doc.get('root', XmlText).insert(0, 'a'.repeat(letters));
  doc.getArray('moves').push(records);
  return index;
}

it('finds every place of a letter when long moves overlap', () => {
  const index = openLog(900, [move(10, 300, 200), move(150, 600, 200)]);
  const placesOf = (clock: number) =>
    index.linksFrom(createID(CLIENT, clock)).map((id) => id.clock);

  expect([9, 10, 149].map(placesOf)).toEqual([[], [300], [439]]);
  expect([150, 209].map(placesOf)).toEqual([
    [440, 600],
    [499, 659],
  ]);
  expect([210, 349, 350].map(placesOf)).toEqual([[660], [799], []]);
  const isCopy = (clock: number) => index.isCopy(createID(CLIENT, clock));
  expect([299, 300, 499, 500].map(isCopy)).toEqual([false, true, true, false]);
});

it('settles a letter about as fast after 20,000 moves as after 20', () => {
  const quickest = (count: number) => {
    const index = openLog(
      count * 2,
      Array.from({ length: count }, (_, i) => move(i, count + i, 1))
    );
    const last = createID(CLIENT, count - 1);
    // Noise on the machine only adds time, so the quickest of several rounds is the honest one.
    const rounds = Array.from({ length: 10 }, () => {
      const start = performance.now();
      for (let i = 0; i < 300; i++) index.settle(last);
      return performance.now() - start;
    });
    return Math.min(...rounds);
  };
  quickest(20);

  // Reading every move makes this hundreds of times slower.
  expect(quickest(20_000) / quickest(20)).toBeLessThan(30);
});

/** An editor open on `text`, or just opened when there is none, that receives one update with these records. */
function receiveLog(discarded: number, records: unknown[], text = 'hello') {
  const peer = new Doc();
  peer.clientID = CLIENT;
  // Yjs keeps deleted content as only a length, so a few bytes can claim any number of letters.
  peer.store.clients.set(CLIENT, [new GC(createID(CLIENT, 0), discarded)]);
  peer.getArray('moves').push(records);

  const doc = new Doc();
  doc.clientID = CLIENT + 1;
  const index = createMoveIndex(doc);
  let crossed: Pick<ReturnType<typeof index.learn>, 'moved' | 'deleted'> = {
    moved: [],
    deleted: [],
  };
  doc.on('beforeObserverCalls', (transaction) => {
    crossed = index.learn(transaction);
  });
  doc.get('root', XmlText).insert(0, text);
  const start = performance.now();
  applyUpdate(doc, encodeStateAsUpdate(peer));
  const settled = [...crossed.moved, ...crossed.deleted].map(index.settle);
  return { index, settled, time: performance.now() - start };
}

const HUGE = 200_000_000;

it.each([
  ['one move', [move(0, 0, HUGE)]],
  [
    'two moves of the same letters',
    [move(0, HUGE, HUGE), move(0, HUGE + 1, HUGE - 1)],
  ],
  [
    'two moves that lead into each other',
    [move(0, HUGE, HUGE), move(HUGE, 1, HUGE - 1)],
  ],
  ['letters without a text node', [['homeless', CLIENT, 0, HUGE]]],
  ['erased letters', [['erased', CLIENT, 0, HUGE]]],
  [
    'erased letters that moved',
    [move(0, HUGE, HUGE), ['erased', CLIENT, 0, HUGE]],
  ],
  ['letters in another order', [['placed', CLIENT, 0, HUGE]]],
])('takes a record that claims 200,000,000 letters: %s', (_, records) => {
  const { index, time } = receiveLog(HUGE * 2, records);
  const start = performance.now();
  for (let i = 0; i < 20; i++) index.settle(createID(CLIENT, i));

  expect(time + performance.now() - start).toBeLessThan(3000);
});

it('opens a document with 10,000 records that claim 200,000,000 letters each', () => {
  const { time } = receiveLog(
    HUGE + 10_000,
    Array.from({ length: 10_000 }, (_, i) => move(0, i, HUGE)),
    ''
  );

  expect(time).toBeLessThan(3000);
});

it('follows a letter through 100,000 moves', () => {
  const count = 100_000;
  const { index, time } = receiveLog(
    count + 1,
    Array.from({ length: count }, (_, i) => move(i, i + 1, 1))
  );

  expect(index.settle(createID(CLIENT, 0)).latest).toEqual(
    createID(CLIENT, count)
  );
  expect(time).toBeLessThan(3000);
});

it('gives up on settling 20,000 letters that all lead to each other', () => {
  const count = 20_000;
  const { time } = receiveLog(
    count,
    [1, 7].flatMap((step) =>
      Array.from({ length: count }, (_, i) => move(i, (i + step) % count, 1))
    )
  );

  // About a second alone, and more on a busy machine. Without a limit it would run for hours.
  expect(time).toBeLessThan(10_000);
}, 30_000);

it('ignores a record that names something other than letters', () => {
  const doc = new Doc();
  doc.clientID = CLIENT;
  const index = createMoveIndex(doc);
  doc.on('beforeObserverCalls', (transaction) => index.learn(transaction));
  const root = doc.get('root', XmlText);
  root.insert(0, 'abc');
  root.insertEmbed(3, new XmlElement('row'));
  root.insert(4, 'def');
  const records = doc.getArray('moves');
  records.push([
    move(3, 4, 1),
    move(0, 3, 1),
    move(1, 2, 3),
    ['homeless', CLIENT, 3, 1],
    move(0, 1_000_000, 1),
    move(2, 6, 1),
  ]);
  const linksOf = (clock: number) =>
    index.linksFrom(createID(CLIENT, clock)).map(({ clock }) => clock);

  expect([0, 1, 2, 3].map(linksOf)).toEqual([[], [], [6], []]);
  expect(index.wasHomeless(createID(CLIENT, 3))).toBe(false);
});

it('keeps a move whose letters Yjs has discarded', () => {
  const { index } = receiveLog(300, [move(0, 100, 100), move(100, 200, 100)]);

  expect(index.settle(createID(CLIENT, 5)).latest).toEqual(
    createID(CLIENT, 205)
  );
});

it('ignores a record of a kind it does not know and reads the ones after it', () => {
  const index = openLog(10, [
    ['swap', CLIENT, 0, CLIENT, 5, 1],
    ['swap', CLIENT, 0, 1],
    ['note', { by: 'a later version' }],
    move(1, 6, 1),
    ['homeless', CLIENT, 2, 1],
  ]);
  const letter = (clock: number) => createID(CLIENT, clock);

  expect([0, 1].map((clock) => index.linksFrom(letter(clock)))).toEqual([
    [],
    [letter(6)],
  ]);
  expect([0, 2].map((clock) => index.wasHomeless(letter(clock)))).toEqual([
    false,
    true,
  ]);
});

it('reads back what another client recorded', () => {
  const other = new Doc();
  other.clientID = CLIENT + 1;
  other.get('root', XmlText).insert(0, 'abcdef');
  const doc = new Doc();
  doc.clientID = CLIENT;
  const index = createMoveIndex(doc);
  doc.on('beforeObserverCalls', (transaction) => index.learn(transaction));
  doc.get('root', XmlText).insert(0, 'abcdef');
  applyUpdate(other, encodeStateAsUpdate(doc));
  const from = createID(CLIENT, 1);
  const to = createID(CLIENT + 1, 3);
  logOf(other).push([
    encodeEntry({ kind: 'move', from, to, length: 2 }),
    encodeEntry({ kind: 'homeless', from: to, length: 3 }),
  ]);
  applyUpdate(doc, encodeStateAsUpdate(other));

  expect(doc.getArray('moves').toJSON()).toEqual([
    ['move', CLIENT, 1, CLIENT + 1, 3, 2],
    ['homeless', CLIENT + 1, 3, 3],
  ]);
  expect(index.linksFrom(createID(CLIENT, 2))).toEqual([
    createID(CLIENT + 1, 4),
  ]);
  expect(index.wasHomeless(createID(CLIENT + 1, 5))).toBe(true);
});

it('reads the notes of undo apart from the moves, and only those about what the document holds', () => {
  const doc = new Doc();
  doc.clientID = CLIENT;
  doc.get('root', XmlText).insert(0, 'abcdef');
  const at = (clock: number) => createID(CLIENT, clock);
  const notes = [
    { kind: 'row', from: at(0), to: at(1) },
    { kind: 'unmade', from: at(2), length: 2 },
    { kind: 'remade', from: at(2), length: 2 },
  ] as const;
  const log = logOf(doc);
  const read: unknown[] = [];
  doc.once('beforeObserverCalls', (transaction) => {
    read.push(readNewNotes(transaction), readNewEntries(transaction));
  });

  log.push([
    ...notes.map(encodeEntry),
    encodeEntry({ kind: 'row', from: at(0), to: at(HUGE) }),
    encodeEntry({ kind: 'unmade', from: at(2), length: HUGE }),
    encodeEntry({ kind: 'unmade', from: at(2), length: 0 }),
  ]);

  expect(read).toEqual([notes, []]);
});
