// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { clientIds, settle, twoPeople } from './canvas-editors';

const TEXT = 'onetwothree';

type People = Awaited<ReturnType<typeof twoPeople>>;

/** When the two people undo: before they see each other's edit, at the same moment after it, or one after the other. */
const moments = ['unseen', 'crossing', 'in turn'] as const;

async function bothUndo(
  { server, an, binh }: People,
  moment: (typeof moments)[number]
) {
  if (moment !== 'unseen') {
    server.release();
    await settle();
  }
  if (moment === 'crossing') server.hold();
  await an.undo();
  if (moment === 'in turn') await settle();
  await binh.undo();
}

/** Makes the edits, each one its own step, then undoes and redoes all of them twice. Both people see every step. */
async function replay({ an, binh }: People, edits: (() => unknown)[]) {
  const states = [an.rows()];
  for (const edit of edits) {
    an.undoManager.stopCapturing();
    await edit();
    await settle();
    states.push(an.rows());
  }
  const check = async (rows: string[]) => {
    await settle();
    expect(an.rows()).toEqual(rows);
    expect(binh.rows()).toEqual(rows);
  };
  for (let round = 0; round < 2; round++) {
    for (const rows of states.slice(0, -1).reverse()) {
      await an.undo();
      await check(rows);
    }
    for (const rows of states.slice(1)) {
      an.undoManager.redo();
      await check(rows);
    }
  }
  expect([...an.errors, ...binh.errors]).toEqual([]);
}

describe.each(clientIds)('undo with two people (%i, %i)', (...ids) => {
  const spots = [
    { first: 3, second: 6, withoutFirst: ['onetwo', 'three'] },
    { first: 6, second: 3, withoutFirst: ['one', 'twothree'] },
    { first: 3, second: 3, withoutFirst: ['one', 'twothree'] },
    { first: 6, second: 0, withoutFirst: [TEXT] },
  ];

  /** An splits the row at one place and Binh at another, before either sees the other's break. */
  const splitTwice = async (first: number, second: number) => {
    const people = await twoPeople([TEXT], [0, first], ids);
    people.binh.caret(0, second);
    await people.an.enter();
    await people.binh.enter();
    return people;
  };

  it.each(spots)(
    'takes back only the row break of the person who undoes it (at $first, the other at $second)',
    async ({ first, second, withoutFirst }) => {
      const people = await splitTwice(first, second);
      await people.meet();
      await people.an.undo();
      expect(await people.meet()).toEqual(withoutFirst);
    }
  );

  it.each(
    spots.flatMap(({ first, second }) =>
      moments.map((moment) => ({ first, second, moment }))
    )
  )(
    'puts the row together when both undo their break (at $first and $second, $moment)',
    async ({ first, second, moment }) => {
      const people = await splitTwice(first, second);
      await bothUndo(people, moment);
      expect(await people.meet()).toEqual([TEXT]);
    }
  );

  it.each([
    [6, 3],
    [0, 6],
  ])(
    'keeps every letter when someone redoes a break after both undid theirs (at %i and %i)',
    async (first, second) => {
      const people = await splitTwice(first, second);
      await bothUndo(people, 'crossing');
      await people.meet();
      people.an.undoManager.redo();
      await settle();
      expect((await people.meet()).join('')).toBe(TEXT);
    }
  );

  it.each([
    { first: 0, second: 5, rows: ['', 'abcde', ''] },
    { first: 2, second: 5, rows: ['ab', 'cde', ''] },
    { first: 5, second: 2, rows: ['ab', 'cde', ''] },
  ])(
    'puts a redone row above the blank one from the end of its text (at $first and $second)',
    async ({ first, second, rows }) => {
      const { an, binh, meet } = await twoPeople(['abcde'], [0, first], ids);
      binh.caret(0, second);
      await an.enter();
      await binh.enter();
      await an.undo();
      await meet();
      an.undoManager.redo();
      await settle();
      await meet();
      expect(an.rows()).toEqual(rows);
    }
  );

  const redone = [
    { first: 2, second: 5, rows: ['ab', 'cde', ''] },
    { first: 5, second: 2, rows: ['ab', 'cde', ''] },
    { first: 0, second: 5, rows: ['', 'abcde', ''] },
    { first: 5, second: 0, rows: ['', 'abcde', ''] },
    { first: 0, second: 2, rows: ['', 'ab', 'cde'] },
    { first: 2, second: 0, rows: ['', 'ab', 'cde'] },
  ];
  it.each(
    redone.flatMap((spot) =>
      moments.flatMap((moment) => [
        { ...spot, moment, redo: 'at the same moment' },
        { ...spot, moment, redo: 'one after the other' },
      ])
    )
  )(
    'puts every row back when both redo their break (at $first and $second, undone $moment, redone $redo)',
    async ({ first, second, rows, moment, redo }) => {
      const people = await twoPeople(['abcde'], [0, first], ids);
      const { server, an, binh, meet } = people;
      binh.caret(0, second);
      await an.enter();
      await binh.enter();
      await bothUndo(people, moment);
      await meet();
      if (redo === 'at the same moment') server.hold();
      an.undoManager.redo();
      await settle();
      binh.undoManager.redo();
      await settle();
      await meet();
      expect(an.rows()).toEqual(rows);
    }
  );

  it.each(['an', 'binh'] as const)(
    'breaks the row again when both undid a break at one place and one redoes it (%s)',
    async (name) => {
      const people = await twoPeople(['abcde'], [0, 1], ids);
      await people.an.enter();
      await people.binh.enter();
      await people.meet();
      people.server.hold();
      await bothUndo(people, 'crossing');
      expect(await people.meet()).toEqual(['abcde']);
      people[name].undoManager.redo();
      await settle();
      expect(await people.meet()).toEqual(['a', 'bcde']);
    }
  );

  it.each(['an', 'binh'] as const)(
    'breaks the row again in front of its first letter (%s)',
    async (name) => {
      const people = await twoPeople(['abcd'], [0, 0], ids);
      await people.an.enter();
      await people.binh.enter();
      await people.meet();
      people.server.hold();
      await bothUndo(people, 'crossing');
      await people.meet();
      expect(people.an.rows()).toEqual(['abcd']);
      people.server.hold();
      people[name].undoManager.redo();
      await settle();
      await people.meet();
      expect(people.an.rows()).toEqual(['', 'abcd']);
    }
  );

  it('keeps the redo of a row break at the first letter that both undid unseen', async () => {
    const people = await twoPeople(['abcd'], [0, 0], ids);
    await people.an.enter();
    await people.binh.enter();
    await bothUndo(people, 'unseen');
    await people.meet();
    expect(people.an.rows()).toEqual(['abcd']);
    people.an.undoManager.redo();
    await settle();
    await people.meet();
    expect(people.an.rows()).toEqual(['', 'abcd']);
  });

  it('puts text back behind the letter it followed when that one is in another row by then', async () => {
    const people = await twoPeople(['abcde', 'fg'], [0, 2], ids);
    const { an, binh, meet } = people;
    binh.caret(0, 3);
    await binh.enter();
    await meet();
    await an.enter();
    await meet();
    expect(an.rows()).toEqual(['ab', 'c', 'de', 'fg']);
    await binh.undo();
    await meet();
    expect(an.rows()).toEqual(['ab', 'cde', 'fg']);
    binh.undoManager.redo();
    await settle();
    await meet();
    expect(an.rows()).toEqual(['ab', 'c', 'de', 'fg']);
  });

  it('brings back a removed row that someone else had taken text out of', async () => {
    const people = await twoPeople(['xy', 'abcd'], [1, 1], ids);
    const { an, binh, meet } = people;
    binh.caret(1, 1);
    await binh.enter();
    await meet();
    an.caret(1, 1);
    await an.backspace();
    await an.backspace();
    await meet();
    expect(an.rows()).toEqual(['xy', 'bcd']);
    await an.undo();
    an.caret(1, 2);
    await an.type('X');
    expect((await meet()).join('')).toBe('xyabXcd');
    expect(an.errors).toEqual([]);
  });

  it('shows a letter once when a redone Enter takes it along', async () => {
    const people = await twoPeople(['abc', 'defgh'], [1, 0], ids);
    const { server, an, binh, meet } = people;
    await binh.enter();
    await binh.type('L');
    an.caret(1, 5);
    await an.type('M');
    await binh.undo();
    server.deliver('binh');
    await settle();
    binh.undoManager.redo();
    await settle();
    const rows = binh.rows();
    expect(rows.join('').split('M')).toHaveLength(2);
    await binh.type('N');
    expect((await meet()).join('').split('M')).toHaveLength(2);
  });

  it.each(moments)(
    'brings text back once when both deleted it and both undo that (%s)',
    async (moment) => {
      const people = await twoPeople(['abcdef'], [0, 4], ids);
      for (const person of [people.an, people.binh]) {
        await person.backspace();
        await person.backspace();
      }
      await bothUndo(people, moment);
      expect(await people.meet()).toEqual(['abcdef']);
    }
  );

  it.each(moments)(
    'brings a row back once when both removed it and both undo that (%s)',
    async (moment) => {
      const people = await twoPeople(['ab', 'cd', 'ef'], [0, 0], ids);
      await people.an.removeRow(1);
      await people.binh.removeRow(1);
      await bothUndo(people, moment);
      await people.meet();
      expect(people.an.rows()).toEqual(['ab', 'cd', 'ef']);
    }
  );

  it.each(moments)(
    'brings a row that an Enter made back once when both removed it (%s)',
    async (moment) => {
      const people = await twoPeople(['abcd', 'ef'], [0, 2], ids);
      await people.an.enter();
      await people.meet();
      people.an.undoManager.stopCapturing();
      people.server.hold();
      await people.an.removeRow(1);
      await people.binh.removeRow(1);
      await bothUndo(people, moment);
      await people.meet();
      expect(people.an.rows()).toEqual(['ab', 'cd', 'ef']);
    }
  );

  const enters = [
    { name: 'two at one place', at: [0], letter: '' },
    { name: 'two at different places', at: [2], letter: '' },
    { name: 'three at one place', at: [0, 0], letter: '' },
    { name: 'three at different places', at: [1, 2], letter: '' },
    { name: 'a letter between the two', at: [1], letter: 'X' },
    { name: 'a letter between the three', at: [1, 1], letter: 'X' },
  ];
  it.each(enters)(
    'redoes what one person undid, twice over ($name)',
    async ({ at, letter }) => {
      const people = await twoPeople(['abcdef'], [0, 2], ids);
      const { server, an } = people;
      server.release();
      const edits = [() => an.enter()];
      for (const offset of at) {
        if (letter) edits.push(() => an.type(letter));
        edits.push(() => {
          const last = an.rows().filter((text) => text !== '').length - 1;
          if (offset > 0) an.caret(last, offset);
          return an.enter();
        });
      }
      await replay(people, edits);
    }
  );

  type An = People['an'];
  const enterAt = (row: number, offset: number) => (an: An) => {
    an.caret(row, offset);
    return an.enter();
  };
  const joinRow = (row: number) => async (an: An) => {
    await an.selectRow(row);
    await an.backspace();
  };
  const typeLines = async (an: An) => {
    an.caret(2, 3);
    for (const line of ['one', 'two', 'three']) {
      await an.enter();
      await an.type(line);
    }
  };
  const steps: { name: string; edits: ((an: An) => unknown)[] }[] = [
    { name: 'three lines typed at once', edits: [typeLines] },
    {
      name: 'a split in front of another',
      edits: [enterAt(0, 4), enterAt(0, 2)],
    },
    {
      name: 'a split row made a list',
      edits: [enterAt(0, 3), (an) => an.list()],
    },
    {
      name: 'a joined row and a blank one removed in front of it',
      edits: [joinRow(2), enterAt(1, 0), (an) => an.removeRow(1)],
    },
  ];
  it.each(steps)(
    'keeps rows in order when one person undoes and redoes ($name)',
    async ({ edits }) => {
      const people = await twoPeople(['abcdef', 'ghij', 'klm'], [0, 0], ids);
      people.server.release();
      await settle();
      await replay(
        people,
        edits.map((edit) => () => edit(people.an))
      );
    }
  );

  it('shows the other person every row of a long paste that was redone', async () => {
    const { server, an, binh } = await twoPeople(['abcdef'], [0, 6], ids);
    server.release();
    await settle();
    an.undoManager.stopCapturing();
    const lines = Array.from({ length: 1200 }, (_, i) => `line ${i}`);
    an.write(['abcdef', ...lines]);
    await settle();
    await an.undo();
    await settle();
    expect(binh.rows()).toEqual(['abcdef']);
    an.undoManager.redo();
    await settle();
    await settle();
    expect(binh.rows()).toEqual(['abcdef', ...lines]);
  });
});

describe.each(clientIds)(
  'a row break that was undone and redone before others saw it (%i, %i)',
  (...ids) => {
    it.each([
      [0, true],
      [0, false],
      [2, true],
      [2, false],
    ])(
      'goes above the text typed below, split at %i, first person %s',
      async (at, isFirst) => {
        const { an, binh, meet } = await twoPeople(['abcdef'], [0, at], ids);
        const [inside, atEnd] = isFirst ? [an, binh] : [binh, an];
        inside.caret(0, at);
        atEnd.caret(0, 6);
        await inside.enter();
        await atEnd.enter();
        await atEnd.type('X');
        await inside.undo();
        inside.undoManager.redo();
        await settle();
        await meet();
        expect(an.rows()).toEqual([
          'abcdef'.slice(0, at),
          'abcdef'.slice(at),
          'X',
        ]);
      }
    );
  }
);
