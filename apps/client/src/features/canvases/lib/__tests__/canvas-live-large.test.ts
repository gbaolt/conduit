// @vitest-environment jsdom
import { CANVAS_YJS_UPDATE_MAX_BYTES } from '@conduit/contract';
import { describe, expect, it } from 'vitest';
import { applyUpdate, Doc, encodeStateAsUpdate } from 'yjs';

import { splitUpdate } from '../yjs-update-parts';
import {
  clientIds,
  createServer,
  openCanvas,
  settle,
  twoPeople,
} from './canvas-editors';

const large = 'many words '.repeat(30_000);

/** The editor takes seconds over this much text when other tests run beside it. */
const TIMEOUT = 30_000;

const expectSendable = ({ stored }: ReturnType<typeof createServer>) => {
  for (const { row } of stored) {
    const { byteLength } = row.update as Uint8Array;
    expect(byteLength).toBeLessThanOrEqual(CANVAS_YJS_UPDATE_MAX_BYTES);
  }
};

/** Comparing the texts themselves would print all of them when they differ. */
const expectText = (rows: string[], wanted: string[]) => {
  expect(rows.map(({ length }) => length)).toEqual(
    wanted.map(({ length }) => length)
  );
  expect(rows.every((text, i) => text === wanted[i])).toBe(true);
};

describe.each(clientIds)(
  'a paragraph larger than one update can be (%i, %i)',
  (...ids) => {
    const paste = async () => {
      const people = await twoPeople(['ab', 'cd'], [0, 1], ids);
      const before = people.server.stored.length;
      await people.an.type(large);
      await settle();
      return { ...people, before };
    };

    it('reaches everyone, and both people keep typing', async () => {
      const { server, an, binh, meet } = await paste();
      await meet();
      expectSendable(server);

      await an.type('X');
      binh.caret(1, 1);
      await binh.type('Y');
      expectText(await meet(), [`a${large}Xb`, 'cYd']);
    });

    it('keeps its text when an Enter in the middle crosses a letter', async () => {
      const { server, an, binh, meet } = await paste();
      await meet();
      server.hold();
      an.caret(0, 1 + large.length / 2);
      await an.enter();
      await binh.type('Y');
      const half = large.slice(0, large.length / 2);
      expectText(
        (await meet()).map((text) => text.replace('Y', '')),
        [`a${half}`, `${half}b`, 'cd']
      );
      expectSendable(server);
    });

    it('takes nothing away when the person leaves before all of it is sent', async () => {
      const { server, before } = await paste();
      expect(server.stored.length).toBeGreaterThan(before + 1);
      const cut = createServer();
      cut.stored.push(...server.stored.slice(0, before + 1));
      const chi = openCanvas(cut, 'chi', 3);
      await settle();
      expect(chi.errors).toEqual([]);
      const [first, second] = chi.rows();
      expect(first!.startsWith('amany words many')).toBe(true);
      expect(first!.endsWith('b')).toBe(true);
      expect(second).toBe('cd');
    });

    it('moves a letter along with the text that an Enter moves', async () => {
      const text = 'many words '.repeat(24_000);
      const { an, binh, meet } = await twoPeople([`a${text}`], [0, 1], ids);
      binh.caret(0, 5);
      await an.enter();
      await binh.type('X');
      expectText(await meet(), ['a', `manyX${text.slice(4)}`]);
    });

    it('keeps one copy when two people press Enter at the same place', async () => {
      const text = 'many words '.repeat(14_000);
      const { an, binh, meet } = await twoPeople([`a${text}`], [0, 1], ids);
      await an.enter();
      await binh.enter();
      expectText(await meet(), ['a', text]);
      await an.undo();
      an.undoManager.redo();
      await settle();
      expectText(await meet(), ['a', text]);
    });
  },
  TIMEOUT
);

it('cuts a long text only between whole letters', () => {
  const doc = new Doc();
  doc.getText('t').insert(0, `x${'🙂'.repeat(1000)}`);
  const parts = splitUpdate(encodeStateAsUpdate(doc), 200)!;

  expect(parts.length).toBeGreaterThan(20);
  const copy = new Doc();
  for (const part of parts) {
    expect(part.byteLength).toBeLessThanOrEqual(200);
    applyUpdate(copy, part);
  }
  expect(copy.getText('t').toString()).toBe(doc.getText('t').toString());
});
