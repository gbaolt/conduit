// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import {
  type ClientIds,
  clientIds,
  openCanvas,
  settle,
  twoPeople,
} from './canvas-editors';

/** Binh's tab sleeps while An types X, and the server prunes the row that adds it. */
async function asleep(rows: string[], at: [number, number], ids: ClientIds) {
  const people = await twoPeople(rows, at, ids);
  const { server, an } = people;
  an.caret(0, 0);
  await an.type('X');
  await settle();
  server.prune(server.stored.length);
  an.caret(...at);
  return people;
}

describe.each(clientIds)(
  'a tab that wakes to a pruned log (%i, %i)',
  (...ids) => {
    it('keeps the text that an Enter moved', async () => {
      const { server, an, meet } = await asleep(['ab', 'wxyz'], [1, 2], ids);
      await an.enter();
      await settle();
      server.reconnect('binh');
      expect(await meet()).toEqual(['Xab', 'wx', 'yz']);
    });

    it('keeps the text that a join moved', async () => {
      const { server, an, meet } = await asleep(['ab', 'cd'], [1, 0], ids);
      await an.backspace();
      await settle();
      server.reconnect('binh');
      expect(await meet()).toEqual(['Xabcd']);
    });

    it('shows the edits that arrive while the checkpoint is being read', async () => {
      const { server, an, binh, meet } = await asleep(
        ['ab', 'wxyz'],
        [1, 2],
        ids
      );
      const answer = server.holdCheckpoints();
      server.reconnect('binh');
      await an.enter();
      await an.type('Y');
      await settle();
      server.deliver('binh');
      await settle();
      expect(binh.rows()).toEqual(['ab', 'wxyz']);

      answer();
      await settle();
      expect(binh.rows()).toEqual(['Xab', 'wx', 'Yyz']);
      expect(await meet()).toEqual(['Xab', 'wx', 'Yyz']);
    });
  }
);

describe.each(clientIds)(
  'someone who opens a canvas after others left (%i, %i)',
  (...ids) => {
    it('keeps what was typed into a row that the checkpoint has empty', async () => {
      const { server, an, binh } = await twoPeople(['ab', 'cd'], [0, 1], ids);
      binh.caret(0, 2);
      await an.backspace();
      await binh.backspace();
      await settle();
      server.prune(server.stored.length);
      await binh.type('Z');
      await settle();
      an.leave();
      binh.leave();
      server.release();

      const chi = openCanvas(server, 'chi', 700_000);
      await settle();
      const dan = openCanvas(server, 'dan', 700_001);
      await settle();
      expect(chi.rows()).toEqual(['Z', 'cd']);
      expect(dan.rows()).toEqual(['Z', 'cd']);
    });
  }
);

describe.each(clientIds)(
  'an Enter at the end of a row that crosses one inside it (%i, %i)',
  (...ids) => {
    it.each([0, 1, 4])('puts the blank row last, split at %i', async (at) => {
      for (const isFirst of [true, false]) {
        const { an, binh, meet } = await twoPeople(['abcde'], [0, at], ids);
        const [inside, atEnd] = isFirst ? [an, binh] : [binh, an];
        inside.caret(0, at);
        atEnd.caret(0, 5);
        await inside.enter();
        await atEnd.enter();
        await meet();
        expect(an.rows()).toEqual([
          'abcde'.slice(0, at),
          'abcde'.slice(at),
          '',
        ]);
        await inside.type('X');
        await atEnd.type('Y');
        await settle();
        expect(an.rows()).toEqual([
          'abcde'.slice(0, at),
          `X${'abcde'.slice(at)}`,
          'Y',
        ]);
      }
    });

    it.each([0, 1, 4])(
      'puts two blank rows last that arrive together, split at %i',
      async (at) => {
        for (const isFirst of [true, false]) {
          const { server, an, binh, meet } = await twoPeople(
            ['abcde'],
            [0, at],
            ids
          );
          const [inside, atEnd] = isFirst ? [an, binh] : [binh, an];
          inside.caret(0, at);
          atEnd.caret(0, 5);
          server.hold();
          await inside.enter();
          await atEnd.enter();
          await atEnd.enter();
          await meet();
          expect(an.rows()).toEqual([
            'abcde'.slice(0, at),
            'abcde'.slice(at),
            '',
            '',
          ]);
        }
      }
    );
  }
);
