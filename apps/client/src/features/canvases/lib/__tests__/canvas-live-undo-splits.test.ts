// @vitest-environment jsdom
import { $getRoot } from 'lexical';
import { expect, it } from 'vitest';

import { createServer, openCanvas, settle } from './canvas-editors';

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
