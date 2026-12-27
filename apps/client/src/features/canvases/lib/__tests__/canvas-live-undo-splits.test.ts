// @vitest-environment jsdom
import { $getRoot, $isElementNode } from 'lexical';
import { describe, expect, it } from 'vitest';

import { createServer, openCanvas, settle } from './canvas-editors';

type Server = ReturnType<typeof createServer>;
type Person = ReturnType<typeof openCanvas>;

async function start(first: number, second: number, third?: number) {
  const server = createServer();
  const an = openCanvas(server, 'an', first);
  const binh = openCanvas(server, 'binh', second);
  const chi =
    third === undefined ? undefined : openCanvas(server, 'chi', third);
  const people = chi ? [an, binh, chi] : [an, binh];
  await settle();
  an.write(['abcdef', 'gh']);
  await settle();
  for (const person of people) person.undoManager.clear();
  server.hold();

  async function check(...rows: string[]) {
    await settle();
    for (const person of people) {
      expect(person.errors).toEqual([]);
      expect(person.rows()).toEqual(rows);
    }
  }

  return { server, an, binh, chi, check };
}

async function split(person: Person, row: number, at: number) {
  person.undoManager.stopCapturing();
  if (at === 0) await person.selectRow(row);
  else person.caret(row, at);
  await person.enter();
  await settle();
}

async function cutRow(person: Person, row: number) {
  person.undoManager.stopCapturing();
  person.binding.editor.update(
    () => {
      const node = $getRoot().getChildAtIndex(row);
      if ($isElementNode(node)) node.clear();
    },
    { discrete: true }
  );
  await settle();
}

async function cut(person: Person, node: number, start: number, end: number) {
  person.undoManager.stopCapturing();
  person.binding.editor.update(
    () => {
      $getRoot().getAllTextNodes()[node]!.select(start, end).removeText();
    },
    { discrete: true }
  );
  await settle();
}

it('joins the suffix after two blank rows arrive with a split below', async () => {
  const { server, an, binh, chi, check } = await start(
    900_000,
    100_001,
    500_002
  );
  await split(an, 0, 3);
  await split(binh, 1, 1);
  await split(chi!, 0, 0);
  await split(chi!, 1, 0);
  server.reconnect('binh');
  await settle();
  server.release();
  await check('', '', 'abc', 'def', 'g', 'h');
  await an.undo();
  await check('', '', 'abcdef', 'g', 'h');
});

it('keeps the restored middle when the earlier of two split points goes away', async () => {
  const { server, an, binh, chi, check } = await start(
    100_000,
    900_001,
    500_002
  );
  await split(an, 0, 4);
  await split(binh, 0, 4);
  await split(chi!, 0, 2);
  await cut(binh, 0, 0, 4);
  server.release();
  await settle();
  await binh.undo();
  await check('ab', '', 'cd', 'ef', 'gh');
  await chi!.undo();
  await check('abcd', '', 'ef', 'gh');
});

it('joins only the uncut part when everyone reconnects together', async () => {
  const { server, an, binh, chi, check } = await start(
    900_000,
    100_001,
    500_002
  );
  await split(an, 1, 2);
  await split(binh, 0, 0);
  await split(chi!, 0, 1);
  await cut(an, 0, 5, 6);
  server.deliver('binh');
  await settle();
  for (const name of ['an', 'binh', 'chi']) server.reconnect(name);
  await settle();
  server.release();
  await check('', 'a', 'bcde', 'gh', '');
  await chi!.undo();
  await check('', 'abcde', 'gh', '');
});

it('joins letters another person just restored to the split row', async () => {
  const { server, an, binh, check } = await start(100_000, 900_001);
  await split(an, 0, 2);
  await split(binh, 1, 1);
  await cut(binh, 0, 4, 6);
  server.reconnect('binh');
  await settle();
  server.release();
  await settle();
  await binh.undo();
  await check('ab', 'cdef', 'g', 'h');
  await an.undo();
  await check('abcdef', 'g', 'h');
});

it('joins after a blank row arrives and another row is cut and split', async () => {
  const { server, an, binh, check } = await start(900_000, 100_001);
  await split(an, 0, 1);
  await split(binh, 0, 0);
  await cut(binh, 1, 0, 2);
  server.reconnect('binh');
  await settle();
  server.release();
  await settle();
  await split(binh, 3, 0);
  await check('', 'a', 'bcdef', '', '');
  await an.undo();
  await check('', 'abcdef', '', '');
});

it('keeps text typed into a row that a repair moved', async () => {
  const { server, an, binh, chi, check } = await start(
    500_000,
    100_001,
    900_002
  );
  await split(an, 0, 0);
  await split(binh, 0, 6);
  await split(chi!, 1, 2);
  await cut(binh, 0, 0, 6);
  server.deliver('binh');
  await settle();
  await binh.selectRow(4);
  await binh.type('AB');
  await settle();
  await binh.selectRow(2);
  await binh.type('CD');
  await settle();
  server.release();
  await check('', 'CD', '', 'gh', 'AB');
  await an.undo();
  await check('', 'CD', '', 'gh', 'AB');
});

function formatsOf(person: Person) {
  return person.binding.editor.read(() =>
    $getRoot()
      .getAllTextNodes()
      .map((node) => [node.getTextContent(), node.hasFormat('bold')])
  );
}

/** Someone who opens the canvas now sees these rows too. */
async function checkNewTab(server: Server, ...rows: string[]) {
  const late = openCanvas(server, 'dung', 777_777);
  await settle();
  expect(late.errors).toEqual([]);
  expect(late.rows()).toEqual(rows);
  late.leave();
}

describe.each([
  [500_000, 100_001, 900_002],
  [100_000, 900_001, 500_002],
])('text whose copy arrives deleted (%i, %i, %i)', (...ids) => {
  it.each([
    { at: 0, from: 3, rows: ['', 'abcdef', 'gh'] },
    { at: 2, from: 3, rows: ['ab', 'cdef', 'gh'] },
    { at: 3, from: 3, rows: ['abc', 'def', 'gh'] },
    { at: 2, from: 0, rows: ['ab', 'cdef', 'gh'] },
  ])(
    'comes back in the row that the split at $at put it in when cut from $from',
    async ({ at, from, rows }) => {
      const { server, an, binh, check } = await start(...ids);
      await cut(an, 0, from, 6);
      server.deliver('chi');
      await settle();
      await split(binh, 0, at);
      server.deliver('chi');
      await settle();
      server.release();
      await settle();
      const cutRows = an.rows();
      for (const round of [1, 2]) {
        await an.undo();
        await check(...rows);
        await checkNewTab(server, ...rows);
        if (round === 2) break;
        an.undoManager.redo();
        await check(...cutRows);
      }
    }
  );

  it('comes back with its format', async () => {
    const { server, an, binh, check } = await start(...ids);
    server.release();
    await settle();
    await an.boldStart();
    server.hold();
    await cut(an, 0, 0, 2);
    server.deliver('chi');
    await settle();
    await split(binh, 0, 0);
    server.deliver('chi');
    await settle();
    server.release();
    await settle();
    await an.undo();
    await check('', 'abcdef', 'gh');
    expect(formatsOf(binh)).toEqual([
      ['ab', true],
      ['cdef', false],
      ['gh', false],
    ]);
  });
});

it.each([
  { from: 0, to: 1, left: 'bcdef' },
  { from: 5, to: 6, left: 'abcde' },
  { from: 1, to: 6, left: 'a' },
])(
  'brings text back beside $left when both split there and only the other row kept it',
  async ({ from, to, left }) => {
    const { server, an, binh, check } = await start(100_000, 900_001);
    await split(an, 0, 0);
    await cut(an, 0, from, to);
    await split(binh, 0, 0);
    server.reconnect('binh');
    await settle();
    server.release();
    await check('', '', left, 'gh');
    await an.undo();
    await check('', '', 'abcdef', 'gh');
  }
);

it('brings a letter back in front of the text typed behind it', async () => {
  const { server, an, binh, chi, check } = await start(
    500_000,
    100_001,
    900_002
  );
  await split(an, 0, 5);
  await split(binh, 1, 1);
  await split(chi!, 0, 5);
  binh.undoManager.stopCapturing();
  binh.caret(0, 6);
  await binh.type('AB');
  await split(binh, 2, 0);
  await cut(an, 1, 0, 1);
  server.reconnect('chi');
  await settle();
  server.release();
  await check('abcde', 'AB', '', 'g', '', 'h');
  await an.undo();
  await check('abcde', 'fAB', '', 'g', '', 'h');
});

it('brings text back in the last row when someone split, joined and split again unseen', async () => {
  const { server, an, binh, check } = await start(500_000, 900_001, 100_002);
  await cut(an, 0, 4, 6);
  server.deliver('chi');
  await settle();
  for (const isAgain of [false, true]) {
    if (isAgain) {
      binh.undoManager.stopCapturing();
      binh.caret(1, 0);
      await binh.backspace();
      await settle();
    }
    await split(binh, 0, 4);
  }
  server.deliver('chi');
  await settle();
  server.release();
  await check('abcd', '', 'gh');
  await an.undo();
  await check('abcd', 'ef', 'gh');
});

it('keeps an empty row instead of giving way to another empty row', async () => {
  const { server, an, binh, chi, check } = await start(
    900_000,
    100_001,
    500_002
  );
  await split(an, 0, 2);
  await split(binh, 0, 1);
  await split(chi!, 0, 1);
  await cut(binh, 1, 0, 5);
  server.deliver('chi');
  await settle();
  for (const name of ['an', 'binh', 'chi']) server.reconnect(name);
  await settle();
  server.release();
  await check('a', '', '', '', 'gh');
  await binh.undo();
  await check('a', '', 'b', 'cdef', 'gh');
});

it("leaves text that undo restored in someone else's row there when undoing an own split", async () => {
  const { server, an, binh, chi, check } = await start(
    900_000,
    100_001,
    500_002
  );
  await split(an, 0, 2);
  await split(binh, 0, 1);
  await split(chi!, 0, 1);
  await cut(binh, 1, 0, 5);
  server.deliver('chi');
  await settle();
  for (const name of ['an', 'binh', 'chi']) server.reconnect(name);
  await settle();
  server.release();
  await check('a', '', '', '', 'gh');
  await binh.undo();
  await check('a', '', 'b', 'cdef', 'gh');
  await binh.undo();
  await check('a', 'b', 'cdef', 'gh');
});

it('moves text back in order when a split goes away after its row did', async () => {
  const { server, an, binh, check } = await start(100_000, 900_001);
  await split(an, 0, 1);
  await split(binh, 0, 3);
  server.deliver('an');
  await settle();
  await split(an, 0, 1);
  await cutRow(an, 2);
  for (const name of ['an', 'binh']) server.reconnect(name);
  await settle();
  server.release();
  await check('a', 'def', '', '', 'gh');
  await binh.undo();
  await check('a', 'def', '', 'gh');
  await an.undo();
  await check('abc', 'def', '', 'gh');
  await an.undo();
  await check('abc', 'def', 'gh');
  await an.undo();
  await check('abcdef', 'gh');
});

describe.each([
  [100_000, 900_001],
  [900_000, 100_001],
])('text that undo brought to a row that is gone (%i, %i)', (...ids) => {
  it('comes back when the split goes away', async () => {
    const { server, an, binh, check } = await start(...ids);
    await split(an, 0, 3);
    await cut(binh, 0, 0, 6);
    server.release();
    await check('', '', 'gh');
    await binh.undo();
    await check('abc', 'def', 'gh');
    binh.undoManager.redo();
    await check('', '', 'gh');
    await an.undo();
    await check('', 'gh');
    await binh.undo();
    await check('abcdef', 'gh');
    binh.undoManager.redo();
    await check('', 'gh');
    await binh.undo();
    await check('abcdef', 'gh');
    await checkNewTab(server, 'abcdef', 'gh');
  });

  it('comes back with its format', async () => {
    const { server, an, binh, check } = await start(...ids);
    server.release();
    await settle();
    await an.boldStart();
    server.hold();
    await split(an, 0, 1);
    await cutRow(binh, 0);
    server.release();
    await check('', '', 'gh');
    await binh.undo();
    await check('a', 'bcdef', 'gh');
    binh.undoManager.redo();
    await check('', '', 'gh');
    await an.undo();
    await check('', 'gh');
    await binh.undo();
    await check('abcdef', 'gh');
    expect(formatsOf(an)).toEqual([
      ['ab', true],
      ['cdef', false],
      ['gh', false],
    ]);
  });

  it('comes back without what someone else erased from it', async () => {
    const { server, an, binh, chi, check } = await start(...ids, 500_002);
    await split(an, 0, 3);
    await cut(binh, 0, 0, 6);
    server.release();
    await settle();
    await binh.undo();
    await cut(chi!, 1, 1, 2);
    await check('abc', 'df', 'gh');
    binh.undoManager.redo();
    await settle();
    await an.undo();
    await check('', 'gh');
    await binh.undo();
    await check('abcdf', 'gh');
  });
});

it('leaves live text in its row when undo finds only an older place for it', async () => {
  const { server, an, binh, check } = await start(900_000, 100_001);
  await split(an, 1, 0);
  await split(binh, 1, 0);
  await cut(an, 1, 0, 2);
  server.release();
  await check('abcdef', '', '', '');
  await an.undo();
  await check('abcdef', '', '', 'gh');
  await split(binh, 3, 0);
  await check('abcdef', '', '', '', 'gh');
  await an.undo();
  await check('abcdef', '', '', 'gh');
  await binh.undo();
  await check('abcdef', '', 'gh');
});

it('brings text back in front of what someone else moved up beside its copy', async () => {
  const { server, an, binh, chi, check } = await start(
    100_000,
    900_001,
    500_002
  );
  await split(an, 0, 5);
  await split(binh, 0, 1);
  await split(chi!, 0, 1);
  await cut(an, 0, 0, 2);
  server.deliver('binh');
  await settle();
  server.release();
  await check('', '', 'cde', 'f', 'gh');
  await binh.undo();
  await check('', 'cde', 'f', 'gh');
  await an.undo();
  await check('a', 'bcde', 'f', 'gh');
});

describe.each([
  [500_000, 100_001, 900_002],
  [900_000, 100_001, 500_002],
])('text cut from a row that three people split (%i, %i, %i)', (...ids) => {
  it.each([
    { at: [1, 0, 4], cutRows: ['', 'a', '', ''], rows: ['', 'a', 'bcd', 'ef'] },
    {
      at: [3, 0, 1],
      cutRows: ['', 'a', 'bc', ''],
      rows: ['', 'a', 'bc', 'def'],
    },
    {
      at: [2, 1, 3],
      cutRows: ['a', 'b', '', ''],
      rows: ['a', 'b', 'c', 'def'],
    },
  ])('all comes back after splits at $at', async ({ at, cutRows, rows }) => {
    const { server, an, binh, chi, check } = await start(...ids);
    await split(an, 0, at[0]!);
    await split(binh, 0, at[1]!);
    await split(chi!, 0, at[2]!);
    await cutRow(an, 1);
    server.reconnect('chi');
    await settle();
    server.release();
    await check(...cutRows, 'gh');
    for (const isLast of [false, true]) {
      await an.undo();
      await check(...rows, 'gh');
      await checkNewTab(server, ...rows, 'gh');
      if (isLast) break;
      an.undoManager.redo();
      await check(...cutRows, 'gh');
    }
    for (const person of [an, binh, chi!]) await person.undo();
    await check('abcdef', 'gh');
  });

  it('comes back without what someone else erased from it', async () => {
    const { server, an, binh, chi, check } = await start(...ids);
    await split(an, 0, 3);
    await split(binh, 0, 0);
    await split(chi!, 0, 1);
    await cut(chi!, 1, 0, 1);
    await cut(an, 1, 1, 3);
    server.reconnect('chi');
    await settle();
    server.release();
    await check('', 'a', 'c', 'd', 'gh');
    await an.undo();
    await check('', 'a', 'c', 'def', 'gh');
  });
});

describe('redoing a cut keeps text that someone else typed beside it', () => {
  describe.each([
    {
      ids: [100_000, 900_001] as const,
      withB: ['abcdef', '', 'B', ''],
      withGhB: ['abcdef', '', 'ghB', ''],
    },
    {
      ids: [900_001, 100_000] as const,
      withB: ['abcdef', 'B', '', ''],
      withGhB: ['abcdef', 'B', 'gh', ''],
    },
  ])('after crossing splits and cuts ($ids)', ({ ids, withB, withGhB }) => {
    it('keeps the letter for both tabs, a late tab, and another undo/redo', async () => {
      const { server, an, binh, check } = await start(ids[0], ids[1]);
      await split(an, 1, 0);
      await split(binh, 1, 2);
      binh.undoManager.stopCapturing();
      binh.caret(1, 0);
      await binh.type('AB');
      await settle();
      server.deliver('an');
      await settle();
      await cut(binh, 1, 0, 1);
      await cutRow(an, 2);
      server.deliver('an');
      await settle();
      server.release();
      await check(...withB);
      await binh.undo();
      await an.undo();
      await an.undo();
      binh.undoManager.redo();
      await settle();
      an.undoManager.redo();
      await check(...withGhB);
      an.undoManager.redo();
      await check(...withB);
      await checkNewTab(server, ...withB);
      await an.undo();
      await check(...withGhB);
      an.undoManager.redo();
      await check(...withB);
    });

    it('keeps bold text typed beside the cut with its format', async () => {
      const { server, an, binh, check } = await start(ids[0], ids[1]);
      server.release();
      await settle();
      an.binding.editor.update(
        () => {
          $getRoot().getAllTextNodes()[1]!.toggleFormat('bold');
        },
        { discrete: true }
      );
      await settle();
      an.undoManager.clear();
      binh.undoManager.clear();
      server.hold();
      await split(an, 1, 0);
      await split(binh, 1, 2);
      binh.undoManager.stopCapturing();
      binh.binding.editor.update(
        () => {
          const selection = $getRoot().getAllTextNodes()[1]!.select(0, 0);
          selection.setFormat(1);
          selection.insertText('AB');
        },
        { discrete: true }
      );
      await settle();
      server.deliver('an');
      await settle();
      await cut(binh, 1, 0, 1);
      await cutRow(an, 2);
      server.deliver('an');
      await settle();
      server.release();
      await check(...withB);
      await binh.undo();
      await an.undo();
      await an.undo();
      binh.undoManager.redo();
      await settle();
      an.undoManager.redo();
      await check(...withGhB);
      an.undoManager.redo();
      await check(...withB);
      await checkNewTab(server, ...withB);
      expect(formatsOf(an)).toEqual([
        ['abcdef', false],
        ['B', true],
      ]);
      expect(formatsOf(binh)).toEqual([
        ['abcdef', false],
        ['B', true],
      ]);
    });
  });

  it('keeps the letter when a third person is in the canvas', async () => {
    const { server, an, binh, check } = await start(100_000, 900_001, 500_002);
    await split(an, 1, 0);
    await split(binh, 1, 2);
    binh.undoManager.stopCapturing();
    binh.caret(1, 0);
    await binh.type('AB');
    await settle();
    server.deliver('an');
    await settle();
    await cut(binh, 1, 0, 1);
    await cutRow(an, 2);
    server.deliver('an');
    await settle();
    server.release();
    await check('abcdef', '', 'B', '');
    await binh.undo();
    await an.undo();
    await an.undo();
    binh.undoManager.redo();
    await settle();
    an.undoManager.redo();
    await check('abcdef', '', 'ghB', '');
    an.undoManager.redo();
    await check('abcdef', '', 'B', '');
    await checkNewTab(server, 'abcdef', '', 'B', '');
    await an.undo();
    await check('abcdef', '', 'ghB', '');
    an.undoManager.redo();
    await check('abcdef', '', 'B', '');
  });

  it('keeps text someone else typed online after undo, undo, redo, redo', async () => {
    const { server, an, binh, check } = await start(100_000, 900_001);
    server.release();
    await settle();
    await split(an, 1, 0);
    await cutRow(an, 2);
    await check('abcdef', '', '');
    await an.undo();
    await check('abcdef', '', 'gh');
    binh.undoManager.stopCapturing();
    binh.caret(1, 2);
    await binh.type('B');
    await check('abcdef', '', 'ghB');
    await an.undo();
    await check('abcdef', 'ghB');
    an.undoManager.redo();
    await check('abcdef', '', 'ghB');
    an.undoManager.redo();
    await check('abcdef', '', 'B');
    await checkNewTab(server, 'abcdef', '', 'B');
    await an.undo();
    await check('abcdef', '', 'ghB');
    an.undoManager.redo();
    await check('abcdef', '', 'B');
  });

  it('keeps bold text someone else typed online after undo, undo, redo, redo', async () => {
    const { server, an, binh, check } = await start(100_000, 900_001);
    server.release();
    await settle();
    an.binding.editor.update(
      () => {
        $getRoot().getAllTextNodes()[1]!.toggleFormat('bold');
      },
      { discrete: true }
    );
    await settle();
    an.undoManager.clear();
    binh.undoManager.clear();
    await split(an, 1, 0);
    await cutRow(an, 2);
    await check('abcdef', '', '');
    await an.undo();
    await check('abcdef', '', 'gh');
    binh.undoManager.stopCapturing();
    binh.binding.editor.update(
      () => {
        const selection = $getRoot().getAllTextNodes()[1]!.select(2, 2);
        selection.setFormat(1);
        selection.insertText('B');
      },
      { discrete: true }
    );
    await check('abcdef', '', 'ghB');
    expect(formatsOf(an)).toEqual([
      ['abcdef', false],
      ['ghB', true],
    ]);
    await an.undo();
    await check('abcdef', 'ghB');
    an.undoManager.redo();
    await check('abcdef', '', 'ghB');
    an.undoManager.redo();
    await check('abcdef', '', 'B');
    await checkNewTab(server, 'abcdef', '', 'B');
    expect(formatsOf(an)).toEqual([
      ['abcdef', false],
      ['B', true],
    ]);
    expect(formatsOf(binh)).toEqual([
      ['abcdef', false],
      ['B', true],
    ]);
  });
});
