// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { clientIds, settle, twoPeople } from './canvas-editors';

describe.each(clientIds)('carets (%i, %i)', (...ids) => {
  it.each([0, 2, 4])(
    'keeps the words apart that two people type at offset %i of a row',
    async (offset) => {
      const { server, an, binh, meet } = await twoPeople(
        ['wxyz'],
        [0, offset],
        ids
      );
      for (const [one, other] of ['A1', 'B2', 'C3']) {
        await an.type(one!);
        server.deliver('binh');
        await settle();
        await binh.type(other!);
        server.deliver('an');
        await settle();
      }
      const text = (await meet()).join('');
      expect(text).toContain('ABC');
      expect(text).toContain('123');
    }
  );

  it('keeps a word together in front of a letter that is also in the word', async () => {
    const { server, an, binh, meet } = await twoPeople(
      ['before after'],
      [0, 7],
      ids
    );
    await an.type('m');
    await an.type('a');
    await binh.type('L');
    server.release();
    await settle();
    await an.type('n');
    const [row] = await meet();
    expect(row).toContain('man');
    expect(row).toContain('after');
  });

  it('keeps a word together when someone else types at that spot before it is done', async () => {
    const { server, an, binh, meet } = await twoPeople(['wxyz'], [0, 2], ids);
    await binh.type('1');
    for (const letter of 'ABC') await an.type(letter);
    server.deliver('binh');
    await settle();
    await binh.type('2');
    const text = (await meet()).join('');
    expect(text).toContain('12');
    expect(text).toContain('ABC');
  });

  it('leaves the caret in a blank row when someone splits another row', async () => {
    const { server, an, binh, meet } = await twoPeople(
      ['wxyz', 'last'],
      [0, 0],
      ids
    );
    server.release();
    await an.enter();
    await settle();
    expect(an.rows()).toEqual(['', 'wxyz', 'last']);
    await binh.selectRow(0);
    an.caret(1, 2);
    await an.enter();
    await settle();
    await binh.type('L');
    await settle();
    await meet();
    expect(binh.rows()).toEqual(['L', 'wxyz', 'la', 'st']);
  });
});
