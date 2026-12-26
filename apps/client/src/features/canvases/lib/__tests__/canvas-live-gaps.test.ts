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

    // Each split is a place in the row that the caret is in after the one before it. Null puts it back in the first row.
    it.each([
      { splits: [2, 0], rows: ['ab', '', 'cdef'] },
      { splits: [2, 2], rows: ['ab', 'cd', 'ef'] },
      { splits: [0, 0, 3], rows: ['', '', 'abc', 'def'] },
      { splits: [1, 1, 1, 1], rows: ['a', 'b', 'c', 'd', 'ef'] },
      { splits: [4, null, 2], rows: ['ab', 'cd', 'ef'] },
      { splits: [2, 4], rows: ['ab', 'cdef', ''] },
    ])(
      'puts blank rows below a row that someone splits at $splits',
      async ({ splits, rows }) => {
        for (const isFirst of [true, false]) {
          for (const blanks of [['stay'], ['stay', 'stay'], ['stay', 'back']]) {
            const { server, an, binh, meet } = await twoPeople(
              ['abcdef', 'next'],
              [0, 6],
              ids
            );
            const [inside, atEnd] = isFirst ? [an, binh] : [binh, an];
            server.hold();
            let row = 0;
            for (const at of splits) {
              if (at === null) {
                row = 0;
                continue;
              }
              if (at === 0) await inside.selectRow(row);
              else {
                // `caret` counts only the rows that hold text.
                const above = inside.rows().slice(0, row).filter(Boolean);
                inside.caret(above.length, at);
              }
              await inside.enter();
              row++;
            }
            for (const from of blanks) {
              if (from === 'back') atEnd.caret(0, 6);
              await atEnd.enter();
            }
            await meet();
            const want = [...rows, ...blanks.map(() => ''), 'next'];
            expect(an.rows()).toEqual(want);
            expect(binh.rows()).toEqual(want);
            await inside.type('X');
            await atEnd.type('Y');
            await settle();
            expect(an.rows()).toEqual(binh.rows());
            expect(an.rows().join('').replace(/[XY]/g, '')).toBe('abcdefnext');
            expect([...an.errors, ...binh.errors]).toEqual([]);
          }
        }
      }
    );

    it('keeps a row where someone put it who saw the splits', async () => {
      for (const isFirst of [true, false]) {
        for (const isBetween of [true, false]) {
          const { server, an, binh, meet } = await twoPeople(
            ['abcdef'],
            [0, 6],
            ids
          );
          const [inside, atEnd] = isFirst ? [an, binh] : [binh, an];
          inside.caret(0, 2);
          await inside.enter();
          inside.caret(1, 2);
          await inside.enter();
          await atEnd.enter();
          server.deliver(atEnd === an ? 'an' : 'binh');
          await settle();
          const row = isBetween ? 1 : 2;
          atEnd.caret(row, 2);
          await atEnd.enter();
          await atEnd.type('note');
          await meet();
          const text = an.rows().filter(Boolean);
          expect(text).toEqual(
            isBetween ? ['ab', 'cd', 'note', 'ef'] : ['ab', 'cd', 'ef', 'note']
          );
          expect(an.rows()).toHaveLength(5);
        }
      }
    });

    it('undoes and redoes both splits after the rows moved', async () => {
      for (const isFirst of [true, false]) {
        const { server, an, binh, meet } = await twoPeople(
          ['abcdef'],
          [0, 6],
          ids
        );
        const [inside, atEnd] = isFirst ? [an, binh] : [binh, an];
        server.hold();
        inside.caret(0, 2);
        await inside.enter();
        inside.caret(1, 2);
        inside.undoManager.stopCapturing();
        await inside.enter();
        await atEnd.enter();
        await meet();
        await inside.undo();
        await settle();
        expect(an.rows()).toEqual(['ab', 'cdef', '']);
        await inside.undo();
        await settle();
        expect(an.rows()).toEqual(['abcdef', '']);
        expect(binh.rows()).toEqual(['abcdef', '']);
        inside.undoManager.redo();
        await settle();
        expect(an.rows()).toEqual(['ab', 'cdef', '']);
        inside.undoManager.redo();
        await settle();
        expect(an.rows()).toEqual(['ab', 'cd', 'ef', '']);
        expect(binh.rows()).toEqual(an.rows());
      }
    });
  }
);

describe.each(clientIds)(
  'text typed below a row that someone else splits (%i, %i)',
  (...ids) => {
    type Person = ReturnType<typeof openCanvas>;
    /** An `E` stands for Enter. */
    const press = async (person: Person, keys: string) => {
      for (const key of keys) {
        await (key === 'E' ? person.enter() : person.type(key));
      }
    };

    describe.each([
      ['', 'X', ['ab', 'cdef', 'X']],
      ['', 'hi', ['ab', 'cdef', 'hi']],
      ['', 'hello', ['ab', 'cdef', 'hello']],
      ['hello', 'world', ['ab', 'hellocdef', 'world']],
      ['', 'XEY', ['ab', 'cdef', 'X', 'Y']],
    ])('with "%s" typed inside and "%s" at the end', (inside, atEnd, rows) => {
      it.each([
        ['with the Enter', []],
        ['after the Enter reached the one who splits', ['inside']],
        ['after the split reached the one who types', ['atEnd']],
        ['after both Enters arrived', ['inside', 'atEnd']],
      ])('keeps it in its row when it comes %s', async (_, reached) => {
        for (const isFirst of [true, false]) {
          const { server, an, binh, meet } = await twoPeople(
            ['abcdef'],
            [0, 2],
            ids
          );
          const [splitter, typist] = isFirst ? [an, binh] : [binh, an];
          typist.caret(0, 6);
          await press(splitter, 'E');
          await press(typist, 'E');
          for (const who of reached) {
            server.deliver((who === 'inside') === isFirst ? 'an' : 'binh');
            await settle();
          }
          await press(splitter, inside);
          await press(typist, atEnd);
          await meet();
          expect(an.rows()).toEqual(rows);
        }
      });
    });
  }
);

describe.each(clientIds)(
  'a row that one person splits while the other joins it to the one above (%i, %i)',
  (...ids) => {
    it.each([true, false])(
      'stays below an Enter in the row above, first person splits: %s',
      async (isFirst) => {
        const { an, binh, meet } = await twoPeople(
          ['abcde', 'fghij'],
          [1, 2],
          ids
        );
        const [splitter, joiner] = isFirst ? [an, binh] : [binh, an];
        await splitter.enter();
        joiner.caret(1, 0);
        await joiner.backspace();
        joiner.caret(0, 3);
        await joiner.enter();
        await meet();
        expect(an.rows()).toEqual(['abc', 'defg', 'hij']);
        expect(binh.rows()).toEqual(an.rows());
      }
    );
  }
);
