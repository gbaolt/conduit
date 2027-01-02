// @vitest-environment jsdom
import { $getRoot, type ElementNode } from 'lexical';
import { describe, expect, it } from 'vitest';

import {
  clientIds,
  createServer,
  openCanvas,
  settle,
  twoPeople,
} from './canvas-editors';

describe.each(clientIds)('the order of letters (%i, %i)', (...ids) => {
  it('puts a letter after the one it was typed after when that one moved', async () => {
    const { an, binh, meet } = await twoPeople(['abcde', 'fghij'], [1, 0], ids);
    await binh.backspace();
    binh.caret(0, 10);
    await an.enter();
    await binh.backspace();
    await an.backspace();
    await an.type('L');
    expect((await meet()).join('')).toBe('abcdeLfghi');
  });

  it('keeps two letters in the order they were typed when an Enter arrives between them', async () => {
    const { server, an, binh, meet } = await twoPeople(['abcde'], [0, 0], ids);
    await binh.enter();
    await an.type('L');
    server.deliver('an');
    await settle();
    await an.type('M');
    expect(await meet()).toEqual(['LMabcde']);
  });

  it('keeps the rows in order when a join and a list cross a list', async () => {
    const { an, binh, meet } = await twoPeople(['abcde', 'fghij'], [1, 0], ids);
    await an.backspace();
    await an.list();
    await binh.list();
    expect((await meet()).join('')).toBe('abcdefghij');
  });

  it.each([
    [3, 6],
    [6, 3],
  ])(
    'keeps both row breaks when two people split a row at %i and at %i',
    async (first, second) => {
      const { an, binh, server } = await twoPeople(
        ['onetwothree'],
        [0, first],
        ids
      );
      binh.caret(0, second);
      await an.enter();
      await binh.enter();
      server.release();
      await settle();
      for (const person of [an, binh]) {
        expect(person.rows()).toEqual(['one', 'two', 'three']);
        expect(person.errors).toEqual([]);
      }
    }
  );

  it('keeps the caret and what was typed at the start of a row when the split above it wins', async () => {
    const { an, binh, meet } = await twoPeople(['onetwothree'], [0, 3], ids);
    binh.caret(0, 6);
    await an.enter();
    await binh.enter();
    await binh.type('X');
    expect(await meet()).toEqual(['one', 'two', 'Xthree']);
    expect(binh.textBeforeCaret()).toBe('X');
  });

  it('keeps the caret of someone who pressed Enter at the start of their row', async () => {
    const { an, binh, meet } = await twoPeople(['onetwothree'], [0, 3], ids);
    binh.caret(0, 6);
    await an.enter();
    await binh.enter();
    await meet();
    await binh.type('X');
    expect(await meet()).toEqual(['one', 'two', 'Xthree']);
  });

  it('keeps a row break in a row that someone else joins to the one above', async () => {
    const { an, binh, meet } = await twoPeople(['ab', 'cdef'], [1, 0], ids);
    binh.caret(1, 2);
    await an.backspace();
    await binh.enter();
    await meet();
    expect(an.rows()).toEqual(['abcd', 'ef']);
  });

  it('keeps a letter typed into the text after a row break that someone else splits off too', async () => {
    const { an, binh, meet } = await twoPeople(['abcdef'], [0, 1], ids);
    binh.caret(0, 4);
    await binh.type('L');
    binh.caret(0, 3);
    await an.enter();
    await binh.enter();
    const letters = [...(await meet()).join('')];
    expect(letters.sort().join('')).toBe('Labcdef');
  });

  it('keeps a row together when someone joins it to one that is made bold', async () => {
    const { an, binh, meet } = await twoPeople(['abcde', 'fghij'], [1, 0], ids);
    await an.backspace();
    await binh.boldStart();
    expect(await meet()).toEqual(['abcdefghij']);
  });

  it('keeps a joined row in order when both type in it after the other made the first one bold', async () => {
    const { server, an, binh, meet } = await twoPeople(
      ['abcde', 'fghij'],
      [1, 1],
      ids
    );
    await binh.boldStart();
    an.caret(1, 0);
    await an.backspace();
    // A caret between nodes makes Lexical type a new node, and joining it writes the row again.
    an.binding.editor.update(
      () => void $getRoot().getFirstChildOrThrow<ElementNode>().select(1, 1),
      { discrete: true }
    );
    server.deliver('binh');
    await settle();
    await binh.type('L');
    await an.type('M');
    const text = (await meet()).join('');
    expect(text.replace(/[LM]/g, '')).toBe('abcdefghij');
    expect([...text].sort().join('')).toBe('LMabcdefghij');
  });

  it('keeps a joined row behind the text that someone else pushes down', async () => {
    const { an, binh, meet } = await twoPeople(['abcde', 'fghij'], [1, 0], ids);
    binh.caret(0, 1);
    await an.backspace();
    await binh.enter();
    expect(await meet()).toEqual(['a', 'bcdefghij']);
  });

  it('keeps a letter in front of text that someone else moved, deleted a letter of and brought back', async () => {
    const { server, an, binh, meet } = await twoPeople(
      ['abcde', 'fg'],
      [0, 3],
      ids
    );
    await binh.enter();
    await binh.backspace();
    server.deliver('an');
    await settle();
    binh.caret(0, 5);
    await binh.backspace();
    an.caret(0, 3);
    await an.type('L');
    await binh.undo();
    expect(await meet()).toEqual(['abcLde', 'fg']);
  });

  it('keeps the text in order when someone splits a row that is joined, split and joined again', async () => {
    const { an, binh, meet } = await twoPeople(['abc', 'def'], [0, 2], ids);
    binh.caret(1, 0);
    await binh.backspace();
    await binh.enter();
    await binh.backspace();
    await an.enter();
    expect(await meet()).toEqual(['ab', 'cdef']);
  });

  it.each([100_002, 500_002, 950_002])(
    'keeps the row breaks of three people (the third is %i)',
    async (third) => {
      const { server, an, binh, meet } = await twoPeople(
        ['abcdefgh'],
        [0, 2],
        ids
      );
      server.release();
      const chi = openCanvas(server, 'chi', third);
      await settle();
      binh.caret(0, 4);
      chi.caret(0, 6);
      await settle();
      server.hold();
      for (const person of [an, binh, chi]) await person.enter();
      await meet();
      for (const person of [an, binh, chi]) {
        expect(person.rows()).toEqual(['ab', 'cd', 'ef', 'gh']);
        expect(person.errors).toEqual([]);
      }
    }
  );

  it.each([
    ['cut from', ''],
    ['put back in', 'end'],
  ])(
    'keeps a row that text was joined into and %s below a split of the row above',
    async (_, text) => {
      const { server, an, binh, meet } = await twoPeople(
        ['onetwo', 'end', 'tail'],
        [0, 6],
        ids
      );
      await an.enter();
      await an.selectRow(2);
      await an.backspace();
      an.undoManager.stopCapturing();
      an.binding.editor.update(
        () => void $getRoot().getAllTextNodes()[1]!.remove(),
        { discrete: true }
      );
      await settle();
      expect(an.rows()).toEqual(['onetwo', '', 'tail']);
      binh.caret(0, 3);
      await binh.enter();
      // The rows of a reconnect arrive in one transaction.
      server.reconnect('binh');
      await settle();
      await meet();
      if (text) await an.undo();
      await meet();
      expect(an.rows()).toEqual(['one', 'two', text, 'tail']);
    }
  );

  it.each([
    ['its own text', ['end', 'tail']],
    ['a joined row too', ['tail']],
  ])(
    'keeps a row that a split made below a split further left after a cut of %s',
    async (_, rest) => {
      const { server, an, binh, meet } = await twoPeople(
        ['onetwo', 'end', 'tail'],
        [0, 3],
        ids
      );
      await an.enter();
      if (rest.length === 1) {
        await an.selectRow(2);
        await an.backspace();
      }
      an.undoManager.stopCapturing();
      an.binding.editor.update(
        () => {
          const row = $getRoot().getChildAtIndex<ElementNode>(1)!;
          for (const text of row.getAllTextNodes()) text.remove();
        },
        { discrete: true }
      );
      await settle();
      binh.caret(0, 1);
      await binh.enter();
      // The rows of a reconnect arrive in one transaction.
      server.reconnect('binh');
      await settle();
      await meet();
      expect(an.rows()).toEqual(['o', 'ne', '', ...rest]);
      await an.undo();
      const rows = await meet();
      expect(rows.join('')).toMatch(/^one(two)?endtail$/);
    }
  );
});

it.each([
  [500_001, 900_001],
  [900_001, 500_001],
])(
  'adds no blank row when three people split one row (%i, %i)',
  async (second, third) => {
    const { server, an, binh, meet } = await twoPeople(
      ['abcdef'],
      [0, 5],
      [100_001, second]
    );
    server.release();
    const chi = openCanvas(server, 'chi', third);
    await settle();
    binh.caret(0, 3);
    chi.caret(0, 1);
    await settle();
    server.hold();
    for (const person of [an, binh, chi]) await person.enter();
    await meet();
    for (const person of [an, binh, chi]) {
      expect(person.rows()).toEqual(['a', 'bc', 'de', 'f']);
      expect(person.errors).toEqual([]);
    }
  }
);

it('leaves a letter alone when the text beside it moves away and comes back', async () => {
  // With these client ids Yjs already puts the letter after the text that came back.
  const { server, an, binh, meet } = await twoPeople(
    ['wxyz'],
    [0, 0],
    [100_000, 900_001]
  );
  binh.caret(0, 4);
  await an.type('A');
  await an.enter();
  await binh.type('L');
  await an.backspace();
  server.sent.length = 0;
  expect(await meet()).toEqual(['AwxyzL']);

  expect(server.sent).toEqual([]);
});

it('takes about as long for the 40th Enter in one row as for the first ones', async () => {
  const { server, an, binh } = await twoPeople(
    ['lorem ipsum '.repeat(16)],
    [0, 50]
  );
  server.release();
  const enters: number[] = [];
  for (let i = 0; i < 40; i++) {
    const start = performance.now();
    await an.enter();
    await settle();
    enters.push(performance.now() - start);
    expect(binh.rows()).toHaveLength(2);
    await an.backspace();
    await settle();
  }

  // Noise on the machine only adds time, so the quickest of several is the honest one.
  const first = Math.min(...enters.slice(0, 10));
  const last = Math.min(...enters.slice(-5));
  expect(last / first).toBeLessThan(10);
}, 60_000);

it('keeps the text when the repairs of three people cross', async () => {
  const server = createServer();
  const an = openCanvas(server, 'an', 100_000);
  const binh = openCanvas(server, 'binh', 500_001);
  const chi = openCanvas(server, 'chi', 900_002);
  const people = [an, binh, chi];
  await settle();
  an.write(['abcde', 'fghij']);
  await settle();
  server.hold();
  for (const person of people) person.caret(1, 3);
  await settle();
  await chi.type('X');
  await binh.enter();
  await binh.backspace();
  server.deliver('chi');
  await settle();
  await an.enter();
  await an.backspace();
  server.deliver('binh');
  await settle();
  server.release();
  for (let i = 0; i < 3; i++) await settle();
  for (const person of people) {
    expect(person.errors).toEqual([]);
    expect(person.rows()).toEqual(['abcde', 'fghXij']);
  }
});

it('keeps rows in order when a split crosses a row emptied by an earlier crossing Enter', async () => {
  const { server, an, binh, meet } = await twoPeople(
    ['abcde', 'fghij'],
    [0, 0],
    [100_000, 500_001]
  );
  await binh.enter();
  await an.enter();
  server.deliver('an');
  await settle();
  binh.caret(0, 4);
  await binh.enter();
  await an.enter();
  const rows = await meet();
  expect(rows.join('')).toBe('abcdefghij');
});

it('deduplicates a letter restored by two concurrent undos when a third Enter strands both', async () => {
  const server = createServer();
  const an = openCanvas(server, 'an', 500_000);
  const binh = openCanvas(server, 'binh', 900_001);
  const chi = openCanvas(server, 'chi', 100_002);
  const people = [an, binh, chi];
  await settle();
  an.write(['abcde', 'fghij']);
  await settle();
  for (const person of people) {
    person.undoManager.clear();
    person.caret(1, 1);
  }
  await settle();
  server.hold();
  await binh.backspace();
  await chi.backspace();
  await an.backspace();
  await an.undo();
  await chi.enter();
  await binh.undo();
  server.release();
  const check = async (text: string) => {
    for (let i = 0; i < 3; i++) await settle();
    for (const person of people) {
      expect(person.errors).toEqual([]);
      expect(person.rows().join('')).toBe(text);
    }
  };
  // Chi deleted the letter too.
  await check('abcdeghij');
  await chi.undo();
  await check('abcdefghij');
});
