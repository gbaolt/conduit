// @vitest-environment jsdom
import { $createHeadingNode } from '@lexical/rich-text';
import { $getRoot, $isElementNode, type ElementNode } from 'lexical';
import { describe, expect, it } from 'vitest';

import { clientIds, createServer, openCanvas, settle } from './canvas-editors';

type Person = ReturnType<typeof openCanvas>;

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

async function joinRow(person: Person, row: number) {
  person.undoManager.stopCapturing();
  await person.selectRow(row);
  await person.backspace();
  await settle();
}

describe.each(clientIds)(
  'a cut row that someone else removes (%i, %i)',
  (...ids) => {
    /** An cuts the text of the row `gh`, and Binh removes the blank row that is left. */
    const start = async () => {
      const server = createServer();
      const an = openCanvas(server, 'an', ids[0]);
      const binh = openCanvas(server, 'binh', ids[1]);
      await settle();
      an.write(['abcdef', 'gh', 'z']);
      await settle();
      for (const person of [an, binh]) person.undoManager.clear();
      const check = async (...rows: string[]) => {
        await settle();
        for (const person of [an, binh]) {
          expect(person.errors).toEqual([]);
          expect(person.rows()).toEqual(rows);
        }
      };
      await cutRow(an, 1);
      await check('abcdef', '', 'z');
      await joinRow(binh, 1);
      await check('abcdef', 'z');
      return { server, an, binh, check };
    };

    it('brings the text back in its own row', async () => {
      const { an, check } = await start();
      await an.undo();
      await check('abcdef', 'gh', 'z');
      an.undoManager.redo();
      await check('abcdef', 'z');
      await an.undo();
      await check('abcdef', 'gh', 'z');
    });

    it('does not add a blank row when the other person undoes after that', async () => {
      const { an, binh, check } = await start();
      await an.undo();
      await binh.undo();
      await check('abcdef', 'gh', 'z');
    });

    it('puts the text in the row that the other person brought back before', async () => {
      const { an, binh, check } = await start();
      await binh.undo();
      await check('abcdef', '', 'z');
      await an.undo();
      await check('abcdef', 'gh', 'z');
      an.undoManager.redo();
      await check('abcdef', '', 'z');
    });
  }
);

describe.each(clientIds)(
  'a cut in a heading that someone else splits (%i, %i)',
  (...ids) => {
    it.each(['an first', 'binh first'])(
      'brings the text back (%s)',
      async (order) => {
        const server = createServer();
        const an = openCanvas(server, 'an', ids[0]);
        const binh = openCanvas(server, 'binh', ids[1]);
        await settle();
        an.write(['abcdefgh']);
        an.binding.editor.update(
          () => {
            const row = $getRoot().getFirstChildOrThrow<ElementNode>();
            row.replace($createHeadingNode('h2'), true);
          },
          { discrete: true }
        );
        await settle();
        for (const person of [an, binh]) person.undoManager.clear();
        server.hold();
        an.binding.editor.update(
          () => {
            $getRoot().getAllTextNodes()[0]!.select(6, 8).removeText();
          },
          { discrete: true }
        );
        binh.caret(0, 6);
        await binh.enter();
        server.release();
        await settle();
        const people = order === 'an first' ? [an, binh] : [binh, an];
        for (const person of people) {
          await person.undo();
          await settle();
        }
        for (const person of [an, binh]) {
          expect(person.errors).toEqual([]);
          expect(person.rows()).toEqual(['abcdefgh']);
          const types = person.binding.editor.read(() =>
            $getRoot()
              .getChildren()
              .map((row) => row.getType())
          );
          expect(types).toEqual(['heading']);
        }
      }
    );
  }
);
