// @vitest-environment jsdom
import { $getRoot, $isElementNode } from 'lexical';
import { describe, expect, it } from 'vitest';

import { clientIds, openCanvas, settle, twoPeople } from './canvas-editors';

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

  /** Everyone sees each edit before the next one. */
  const editInTurn = async (
    rows: string[],
    edits: ((people: People) => unknown)[]
  ) => {
    const people = await twoPeople(rows, [0, 0], ids);
    people.server.release();
    for (const edit of edits) {
      people.an.undoManager.stopCapturing();
      people.binh.undoManager.stopCapturing();
      await edit(people);
      await settle();
      expect(people.binh.rows()).toEqual(people.an.rows());
    }
    expect([...people.an.errors, ...people.binh.errors]).toEqual([]);
    return people.an.rows();
  };
  type Name = 'an' | 'binh';
  const entersAt = (name: Name, row: number, offset: number) => (all: People) =>
    enterAt(row, offset)(all[name]);
  const types =
    (name: Name, row: number, offset: number, text: string) =>
    async (all: People) => {
      all[name].caret(row, offset);
      await all[name].type(text);
    };
  const undoes = (name: Name) => (all: People) => all[name].undo();
  const redoes = (name: Name) => (all: People) => all[name].undoManager.redo();

  const kept: {
    name: string;
    edits: ((people: People) => unknown)[];
    rows: string[];
  }[] = [
    {
      name: 'behind the text that an Enter moved',
      edits: [entersAt('an', 0, 3), types('binh', 1, 3, 'X'), undoes('an')],
      rows: ['abcdefX', 'ghi'],
    },
    {
      name: 'in front of the text that an Enter moved',
      edits: [entersAt('an', 0, 3), types('binh', 1, 0, 'X'), undoes('an')],
      rows: ['abcXdef', 'ghi'],
    },
    {
      name: 'in a row that the other person added',
      edits: [
        async ({ an }) => {
          an.caret(0, 6);
          await an.enter();
          await an.type('new');
        },
        types('binh', 1, 3, 'X'),
        undoes('an'),
      ],
      rows: ['abcdef', 'X', 'ghi'],
    },
    {
      name: 'in a text node that the other person made',
      edits: [
        entersAt('binh', 0, 6),
        async ({ an }) => {
          await an.selectRow(1);
          await an.type('new');
        },
        types('binh', 1, 3, 'X'),
        undoes('an'),
      ],
      rows: ['abcdef', 'X', 'ghi'],
    },
    {
      name: 'in a joined row, once its author redoes it',
      edits: [
        (all) => joinRow(1)(all.an),
        types('binh', 0, 9, 'X'),
        undoes('an'),
        undoes('binh'),
        redoes('an'),
        redoes('binh'),
      ],
      rows: ['abcdefghiX'],
    },
  ];
  it.each(kept)(
    'keeps what someone else typed $name',
    async ({ edits, rows }) => {
      expect(await editInTurn(['abcdef', 'ghi'], edits)).toEqual(rows);
    }
  );

  it('makes only the same word bold again when someone else typed behind it', async () => {
    const people = await twoPeople(['abcdef'], [0, 6], ids);
    const { an, binh } = people;
    people.server.release();
    const boldText = () =>
      [an, binh].map(({ binding }) =>
        binding.editor.read(() =>
          $getRoot()
            .getAllTextNodes()
            .filter((node) => node.hasFormat('bold'))
            .map((node) => node.getTextContent())
            .join('|')
        )
      );
    await an.boldStart();
    await settle();
    await binh.type('X');
    await settle();
    for (let round = 0; round < 2; round++) {
      await an.undo();
      await settle();
      expect(boldText()).toEqual(['', '']);
      await binh.undo();
      await settle();
      an.undoManager.redo();
      await settle();
      binh.undoManager.redo();
      await settle();
      expect(boldText()).toEqual(['ab', 'ab']);
      expect([an.rows(), binh.rows()]).toEqual([['abcdefX'], ['abcdefX']]);
    }
  });

  it.each([
    [2, 4],
    [4, 4],
    [4, 2],
  ])(
    'brings back rows in their order when both undo a break and then redo it (at %i and %i)',
    async (first, second) => {
      const { server, an, binh, meet } = await twoPeople(
        ['milk', 'eggs', 'bread'],
        [1, first],
        ids
      );
      binh.caret(1, second);
      const add = async (person: typeof an, text: string) => {
        await person.enter();
        await person.type(text);
      };
      await Promise.all([add(an, 'A'), add(binh, 'B')]);
      const edited = await meet();
      server.release();
      for (let round = 0; round < 2; round++) {
        await an.undo();
        await settle();
        await binh.undo();
        expect(await meet()).toEqual(['milk', 'eggs', 'bread']);
        an.undoManager.redo();
        await settle();
        binh.undoManager.redo();
        expect(await meet()).toEqual(edited);
      }
    }
  );

  it('brings text back as plain as it was behind a bold word that someone split', async () => {
    const people = await twoPeople(['abcdef'], [0, 1], ids);
    const { an, binh } = people;
    people.server.release();
    await an.boldStart();
    await settle();
    an.undoManager.clear();
    an.caret(0, 1);
    await an.enter();
    await settle();
    await binh.selectRow(1);
    binh.binding.editor.update(() => void $getRoot().selectEnd(), {
      discrete: true,
    });
    await binh.type('X');
    await settle();
    const formats = () =>
      [an, binh].map(({ binding }) =>
        binding.editor.read(() =>
          $getRoot()
            .getAllTextNodes()
            .map((node) => [node.getTextContent(), node.hasFormat('bold')])
        )
      );
    const before = formats();
    expect(before[0]).toEqual([
      ['a', true],
      ['b', true],
      ['cdefX', false],
    ]);
    await an.undo();
    await settle();
    await binh.undo();
    await settle();
    an.undoManager.redo();
    await settle();
    binh.undoManager.redo();
    await settle();
    expect(formats()).toEqual(before);
  });

  it('keeps the text when both undo their break, the upper one first', async () => {
    const edits = [entersAt('an', 0, 2), entersAt('binh', 1, 2)];
    const undo = [undoes('an'), undoes('binh')];
    const redo = [redoes('an'), redoes('binh')];
    const rows = await editInTurn(
      ['abcdef'],
      [...edits, ...undo, ...redo, ...undo]
    );
    expect(rows).toEqual(['abcdef']);
  });

  it('does not take back an older step along with one that has nothing left to undo', async () => {
    const rows = await editInTurn(
      ['abc'],
      [
        entersAt('an', 0, 2),
        types('binh', 1, 1, 'XY'),
        undoes('an'),
        entersAt('binh', 0, 1),
        entersAt('an', 1, 1),
        entersAt('an', 1, 0),
        undoes('binh'),
        types('binh', 1, 1, 'Z'),
        undoes('an'),
      ]
    );
    expect([...rows.join('')].sort().join('')).toBe('XYZabc');
  });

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

describe.each(clientIds)(
  'undo of cut text after a crossing split (%i, %i)',
  (...ids) => {
    it.each([0, 1, 3])(
      'brings cut text back when edits arrive together, other split at %i',
      async (col) => {
        const { server, an, binh } = await twoPeople(
          ['onetwo', 'end', 'tail'],
          [0, 3],
          ids
        );
        await an.enter();
        await settle();
        an.undoManager.stopCapturing();
        an.binding.editor.update(
          () => {
            const row = $getRoot().getChildAtIndex(1);
            if (!$isElementNode(row)) throw new Error('missing row 1');
            const [text] = row.getAllTextNodes();
            text?.select(0, text.getTextContentSize()).removeText();
          },
          { discrete: true }
        );
        await settle();
        binh.caret(0, col);
        await binh.enter();
        await settle();
        server.reconnect('binh');
        server.reconnect('an');
        await settle();
        server.release();
        await settle();
        await settle();
        expect(binh.rows()).toEqual(an.rows());

        await an.undo();
        await settle();
        await settle();
        expect(an.errors).toEqual([]);
        expect(binh.errors).toEqual([]);
        expect(binh.rows()).toEqual(an.rows());
        expect(an.rows().join('')).toBe('onetwoendtail');

        an.undoManager.redo();
        await settle();
        await settle();
        expect(binh.rows()).toEqual(an.rows());
        expect(an.rows().join('')).toBe('oneendtail');

        await an.undo();
        await settle();
        await settle();
        expect(binh.rows()).toEqual(an.rows());
        expect(an.rows().join('')).toBe('onetwoendtail');
      }
    );

    it('does not let the other person undo bring back cut text', async () => {
      const { server, an, binh } = await twoPeople(
        ['onetwo', 'end'],
        [0, 3],
        ids
      );
      await an.enter();
      await settle();
      an.undoManager.stopCapturing();
      an.binding.editor.update(
        () => {
          $getRoot().getAllTextNodes()[1]!.remove();
        },
        { discrete: true }
      );
      await settle();
      binh.caret(0, 1);
      await binh.enter();
      await settle();
      server.reconnect('binh');
      server.reconnect('an');
      await settle();
      server.release();
      await settle();
      await settle();

      await binh.undo();
      await settle();
      await settle();
      expect(an.errors).toEqual([]);
      expect(binh.errors).toEqual([]);
      expect(binh.rows()).toEqual(an.rows());
      expect(an.rows()).toEqual(['one', '', 'end']);
    });

    it('keeps screens in sync when cut is undone, redone, other undoes, and cut is undone again', async () => {
      const { server, an, binh } = await twoPeople(
        ['abcdef', 'gh'],
        [0, 3],
        ids
      );
      await an.enter();
      await settle();
      an.undoManager.stopCapturing();
      an.binding.editor.update(
        () => {
          $getRoot().getAllTextNodes()[1]!.remove();
        },
        { discrete: true }
      );
      await settle();
      binh.caret(0, 1);
      await binh.enter();
      await settle();
      server.reconnect('binh');
      server.reconnect('an');
      await settle();
      server.release();
      await settle();
      await settle();

      await an.undo();
      await settle();
      await settle();
      expect(binh.rows()).toEqual(an.rows());
      expect(an.rows().join('')).toBe('abcdefgh');

      an.undoManager.redo();
      await settle();
      await settle();
      expect(binh.rows()).toEqual(an.rows());
      expect(an.rows().join('')).toBe('abcgh');

      await binh.undo();
      await settle();
      await settle();
      expect(binh.rows()).toEqual(an.rows());
      expect(an.rows().join('')).toBe('abcgh');

      await an.undo();
      await settle();
      await settle();
      expect(binh.rows()).toEqual(an.rows());
      expect(an.rows().join('')).toBe('abcdefgh');
    });

    it('restores cut tail letter live without undoing the split', async () => {
      const { server, an, binh } = await twoPeople(
        ['abcdef', 'gh'],
        [0, 1],
        ids
      );
      await an.enter();
      await settle();
      an.undoManager.stopCapturing();
      an.binding.editor.update(
        () => {
          const text = $getRoot().getAllTextNodes()[1]!;
          text.select(4, 5).removeText();
        },
        { discrete: true }
      );
      await settle();
      binh.caret(0, 0);
      await binh.enter();
      await settle();
      server.release();
      await settle();
      await settle();

      await an.undo();
      await settle();
      await settle();
      expect(an.errors).toEqual([]);
      expect(binh.errors).toEqual([]);
      expect(binh.rows()).toEqual(an.rows());
      expect(an.rows().join('')).toBe('abcdefgh');
      expect(an.rows()).toContain('a');
    });
  }
);

describe.each(clientIds)(
  'shared cuts stay gone until the last cutter undoes (%i, %i)',
  (...ids) => {
    const cutRange = (
      person: Awaited<ReturnType<typeof twoPeople>>['an'],
      rowIndex: number,
      from: number,
      to: number
    ) => {
      person.undoManager.stopCapturing();
      person.binding.editor.update(
        () => {
          const text = $getRoot().getAllTextNodes()[rowIndex]!;
          text.select(from, to).removeText();
        },
        { discrete: true }
      );
    };

    it('keeps overlapping cuts on a plain row gone until both undo, and redoes cleanly', async () => {
      const { server, an, binh } = await twoPeople(
        ['abcdef', 'gh'],
        [0, 0],
        ids
      );
      cutRange(an, 0, 0, 6);
      cutRange(binh, 0, 3, 6);
      await settle();
      server.release();
      await settle();
      await settle();
      expect(an.rows()).toEqual(['', 'gh']);
      expect(binh.rows()).toEqual(['', 'gh']);

      // An undoes cutting "abcdef": "abc" returns, "def" stays gone because Binh's cut stands.
      await an.undo();
      await settle();
      await settle();
      expect(an.rows()).toEqual(['abc', 'gh']);
      expect(binh.rows()).toEqual(['abc', 'gh']);

      // Binh undoes cutting "def": now no cut stands, so "def" returns once.
      await binh.undo();
      await settle();
      await settle();
      expect(an.rows()).toEqual(['abcdef', 'gh']);
      expect(binh.rows()).toEqual(['abcdef', 'gh']);

      // An redoes cutting "abcdef": all six letters go away again.
      an.undoManager.redo();
      await settle();
      await settle();
      expect(an.rows()).toEqual(['', 'gh']);
      expect(binh.rows()).toEqual(['', 'gh']);

      // An undoes again: only An's cut stood, so all six letters return.
      await an.undo();
      await settle();
      await settle();
      expect(an.rows()).toEqual(['abcdef', 'gh']);
      expect(binh.rows()).toEqual(['abcdef', 'gh']);
    });

    it('keeps a shared cut gone after both split and cut the same letter', async () => {
      const { server, an, binh } = await twoPeople(
        ['abcdef', 'gh'],
        [1, 1],
        ids
      );
      await an.enter();
      await binh.enter();
      await settle();
      cutRange(an, 2, 0, 1);
      cutRange(binh, 2, 0, 1);
      await settle();
      server.release();
      await settle();
      await settle();

      await binh.undo();
      await settle();
      await settle();
      expect(an.rows().join('')).toBe('abcdefg');
      expect(binh.rows()).toEqual(an.rows());

      await an.undo();
      await settle();
      await settle();
      expect(an.rows().join('')).toBe('abcdefgh');
      expect(binh.rows()).toEqual(an.rows());

      binh.undoManager.redo();
      await settle();
      await settle();
      expect(an.rows().join('')).toBe('abcdefg');
      expect(binh.rows()).toEqual(an.rows());
    });

    it('keeps another user cut gone even after that user reloads and loses undo history', async () => {
      const { server, an, binh } = await twoPeople(
        ['abcdef', 'gh'],
        [0, 0],
        ids
      );
      cutRange(an, 0, 0, 6);
      cutRange(binh, 0, 3, 6);
      await settle();
      server.release();
      await settle();
      await settle();

      // Binh leaves and reopens the canvas (undo history gone).
      binh.leave();
      const reloaded = openCanvas(server, 'binh2', ids[1] + 10);
      await settle();
      await settle();

      await an.undo();
      await settle();
      await settle();
      expect(an.rows()).toEqual(['abc', 'gh']);
      expect(reloaded.rows()).toEqual(['abc', 'gh']);
      reloaded.leave();
    });

    it('takes restored shared-cut letters away again when the first undoer redoes', async () => {
      const { server, an, binh } = await twoPeople(
        ['abcdef', 'gh'],
        [0, 0],
        ids
      );
      cutRange(an, 0, 0, 6);
      cutRange(binh, 0, 3, 6);
      await settle();
      server.release();
      await settle();
      await settle();
      expect(an.rows()).toEqual(['', 'gh']);

      await an.undo();
      await settle();
      await settle();
      expect(an.rows()).toEqual(['abc', 'gh']);
      expect(binh.rows()).toEqual(['abc', 'gh']);

      await binh.undo();
      await settle();
      await settle();
      expect(an.rows()).toEqual(['abcdef', 'gh']);
      expect(binh.rows()).toEqual(['abcdef', 'gh']);

      an.undoManager.redo();
      await settle();
      await settle();
      expect(an.rows()).toEqual(['', 'gh']);
      expect(binh.rows()).toEqual(['', 'gh']);

      await an.undo();
      await settle();
      await settle();
      expect(an.rows()).toEqual(['abcdef', 'gh']);
      expect(binh.rows()).toEqual(['abcdef', 'gh']);
    });
  }
);
