// @vitest-environment jsdom
import {
  INSERT_ORDERED_LIST_COMMAND,
  REMOVE_LIST_COMMAND,
} from '@lexical/list';
import { describe, expect, it } from 'vitest';

import { clientIds, openCanvas, settle, twoPeople } from './canvas-editors';

describe.each(clientIds)('live edits at one spot (%i, %i)', (...ids) => {
  it('keeps both editors live after a remote edit empties the text at a caret', async () => {
    const { server, an, binh, meet } = await twoPeople(['pr'], [0, 1], ids);
    await an.enter();
    await binh.backspace();
    server.deliver('binh');
    await settle();
    await an.type('012');
    expect(await meet()).toEqual(['012r']);

    await binh.type('Z');
    await settle();
    expect(an.rows().join('')).toContain('Z');
  });

  it('keeps one copy of the text after two crossing Enters', async () => {
    const { an, binh, meet } = await twoPeople(['wxyz'], [0, 2], ids);
    await an.enter();
    await binh.enter();
    expect(await meet()).toEqual(['wx', 'yz']);
  });

  it('keeps one copy when three people press Enter', async () => {
    const { server, an, binh, meet } = await twoPeople(['wxyz'], [0, 2], ids);
    server.release();
    const chi = openCanvas(server, 'chi', 500_002);
    await settle();
    for (const person of [an, binh, chi]) person.caret(0, 2);
    await settle();
    server.hold();
    for (const person of [an, binh, chi]) await person.enter();
    expect(await meet()).toEqual(['wx', 'yz']);
    expect(chi.rows()).toEqual(an.rows());
  });

  it('keeps a letter deleted when a crossing Enter moved it', async () => {
    const { an, binh, meet } = await twoPeople(['wxyz'], [0, 2], ids);
    binh.caret(0, 3);
    await an.enter();
    await binh.backspace();
    expect(await meet()).toEqual(['wx', 'z']);
  });

  it('moves a letter and its caret along when someone splits the row above them', async () => {
    const { an, binh, meet } = await twoPeople(['wxyz'], [0, 1], ids);
    binh.caret(0, 3);
    await an.enter();
    await binh.type('L');
    expect(await meet()).toEqual(['w', 'xyLz']);

    expect(binh.textBeforeCaret()).toBe('xyL');
  });

  it('keeps a letter typed at the start of a row that someone joins to the one above', async () => {
    const { an, binh, meet } = await twoPeople(['ab', 'cd'], [1, 0], ids);
    await an.backspace();
    await binh.type('L');
    expect(await meet()).toEqual(['abLcd']);
  });

  it('keeps a letter typed into a row that someone turns into a list', async () => {
    const { an, binh, meet } = await twoPeople(['ab', 'cd'], [1, 1], ids);
    await an.list();
    await binh.type('L');
    expect(await meet()).toEqual(['ab', 'cLd']);
  });

  it('keeps one copy when one of two crossing Enters is undone', async () => {
    const { an, binh, meet } = await twoPeople(['wxyz'], [0, 2], ids);
    await an.enter();
    await binh.enter();
    an.undoManager.undo();
    const rows = await meet();
    expect(rows.join('')).toBe('wxyz');
  });

  it('keeps emoji whole after two crossing Enters', async () => {
    const { an, binh, meet } = await twoPeople(['ab😀cd😀ef'], [0, 2], ids);
    await an.enter();
    await binh.enter();
    expect(await meet()).toEqual(['ab', '😀cd😀ef']);
  });

  it('keeps a letter typed at the start of a row that someone else pushes down', async () => {
    const { an, binh, meet } = await twoPeople(['wxyz'], [0, 0], ids);
    await an.enter();
    await binh.type('L');
    expect(await meet()).toEqual(['Lwxyz']);
  });

  it('keeps the rest of the row after a letter typed between two crossing Enters', async () => {
    const { an, binh, meet } = await twoPeople(['wxyz'], [0, 2], ids);
    await an.enter();
    await binh.enter();
    await an.type('L');
    expect(await meet()).toEqual(['wx', 'Lyz']);
  });

  it('keeps both editors live when several edits cross an Enter at once', async () => {
    const { an, binh, meet } = await twoPeople(['wxyz'], [0, 0], ids);
    await an.enter();
    await binh.type('L');
    await binh.enter();
    expect((await meet()).join('')).toBe('Lwxyz');
  });

  it('keeps a row that one person split and joined while the other deleted its first letter', async () => {
    const { an, binh, meet } = await twoPeople(['wxyz'], [0, 1], ids);
    await an.enter();
    await an.backspace();
    await binh.backspace();
    expect(await meet()).toEqual(['xyz']);
  });

  it('keeps one copy when an Enter is undone after a crossing Enter arrived', async () => {
    const { server, an, binh, meet } = await twoPeople(['wxyz'], [0, 2], ids);
    await an.enter();
    await binh.enter();
    server.deliver('an');
    await settle();
    await an.undo();
    expect((await meet()).join('')).toBe('wxyz');
  });

  it('shows the same rows to both when a letter crosses an Enter that is undone', async () => {
    const { an, binh, meet } = await twoPeople(['wxyz'], [0, 0], ids);
    await binh.enter();
    await binh.undo();
    await an.type('L');
    expect(await meet()).toEqual(['Lwxyz']);
  });

  it.each([
    ['plain rows', REMOVE_LIST_COMMAND],
    ['a numbered list', INSERT_ORDERED_LIST_COMMAND],
  ])(
    'keeps text typed in a new list item when someone else turns the list into %s',
    async (_kind, command) => {
      const { server, an, binh, meet } = await twoPeople(
        ['wxyz', 'last'],
        [0, 4],
        ids
      );
      await an.list();
      server.release();
      await settle();
      server.hold();
      await binh.enter();
      await binh.type('L');
      an.binding.editor.dispatchCommand(command, undefined);
      await settle();
      const letters = (await meet()).join('').replaceAll('\n', '');
      expect(letters).toBe('wxyzLlast');
    }
  );

  it('shows a letter once when someone else turns its row into a list', async () => {
    const { an, binh, meet } = await twoPeople(['wxyz'], [0, 2], ids);
    await an.enter();
    await an.backspace();
    await an.type('L');
    await binh.list();
    const letters = [...(await meet()).join('')];
    expect(letters.sort().join('')).toBe('Lwxyz');
  });

  it('keeps a row that one person joins to the one above while the other pushes it down and back', async () => {
    const { server, an, binh, meet } = await twoPeople(
      ['ab', 'cd'],
      [1, 0],
      ids
    );
    await binh.backspace();
    await an.enter();
    server.deliver('binh');
    await settle();
    await an.backspace();
    expect((await meet()).join('')).toBe('abcd');
  });

  it('keeps a letter typed at the start of a row that two people push down', async () => {
    const { server, an, binh, meet } = await twoPeople(['abc'], [0, 1], ids);
    server.release();
    const chi = openCanvas(server, 'chi', 500_002);
    await settle();
    chi.caret(0, 1);
    await settle();
    server.hold();
    await chi.enter();
    for (const name of ['an', 'binh']) server.deliver(name);
    await settle();
    await chi.enter();
    await binh.backspace();
    await an.type('L');
    await binh.type('M');
    const rows = await meet();
    expect([...rows.join('')].sort().join('')).toBe('LMbc');
  });

  it('keeps letters that two people type where someone made the text bold', async () => {
    const { server, an, binh, meet } = await twoPeople(['abcde'], [0, 1], ids);
    await binh.boldStart();
    server.deliver('an');
    await settle();
    await binh.type('L');
    await an.type('M');
    const rows = await meet();
    expect([...rows.join('')].sort().join('')).toBe('LMabcde');
  });

  it('keeps one copy when two people type at the edge of text they both made bold', async () => {
    const { an, binh, meet } = await twoPeople(['abcde'], [0, 2], ids);
    await an.boldStart();
    await an.type('L');
    await binh.boldStart();
    await binh.type('M');
    const rows = await meet();
    expect([...rows.join('')].sort().join('')).toBe('LMabcde');
  });

  it('keeps a letter typed at the start of a row when the Enter that pushed it down is undone', async () => {
    const { server, an, binh, meet } = await twoPeople(['abcde'], [0, 0], ids);
    await binh.type('L');
    await an.enter();
    server.deliver('an');
    await settle();
    await an.undo();
    expect(await meet()).toEqual(['Labcde']);
  });

  it('keeps a letter deleted from a joined row when someone else splits and joins that row', async () => {
    const { an, binh, meet } = await twoPeople(['abcde', 'fghij'], [1, 0], ids);
    await an.type('L');
    await binh.backspace();
    binh.caret(0, 10);
    await an.enter();
    await binh.backspace();
    await an.backspace();
    await an.type('M');
    const rows = await meet();
    expect([...rows.join('')].sort().join('')).toBe('LMabcdefghi');
  });

  it('keeps letters deleted from a row that someone else pushes down and pulls back up', async () => {
    const { server, an, binh, meet } = await twoPeople(
      ['abc', 'def'],
      [1, 1],
      ids
    );
    binh.caret(1, 2);
    await an.enter();
    await binh.backspace();
    await an.backspace();
    server.deliver('an');
    await settle();
    await binh.backspace();
    expect((await meet()).join('')).toBe('abcf');
  });

  it('keeps a letter deleted from a row that one person joins to text another one moves', async () => {
    const { server, an, binh, meet } = await twoPeople(
      ['abc', 'def'],
      [0, 0],
      ids
    );
    server.release();
    const chi = openCanvas(server, 'chi', 500_002);
    await settle();
    server.hold();
    binh.caret(1, 3);
    chi.caret(1, 0);
    await chi.backspace();
    await an.enter();
    await binh.backspace();
    expect((await meet()).join('')).toBe('abcde');
    expect(chi.rows()).toEqual(an.rows());
  });

  it('keeps a letter typed where someone else saw the text run out of letters', async () => {
    const { server, an, binh, meet } = await twoPeople(['abcde'], [0, 1], ids);
    await binh.backspace();
    await an.enter();
    server.deliver('an');
    await settle();
    await an.backspace();
    await binh.type('L');
    expect((await meet()).join('')).toBe('Lbcde');
  });

  it('settles two crossing Enters after one of them is joined and loses a letter', async () => {
    const { an, binh, meet } = await twoPeople(['abcde'], [0, 4], ids);
    await an.enter();
    await binh.enter();
    await an.backspace();
    an.caret(0, 5);
    await an.backspace();
    expect((await meet()).join('')).toBe('abcd');
  });

  it('keeps the text of a row that two people turn into a list and back', async () => {
    const { server, an, binh, meet } = await twoPeople(
      ['abcde', 'fghij'],
      [1, 2],
      ids
    );
    await binh.list();
    await an.list();
    server.deliver('binh');
    await settle();
    await an.list();
    await binh.list();
    expect((await meet()).join('').replaceAll('\n', '')).toBe('abcdefghij');
  });
});

it('sends a move and its record in one batch', async () => {
  const { server, an } = await twoPeople(['wxyz'], [0, 2]);
  server.sent.length = 0;
  await an.enter();
  await settle();
  expect(server.sent).toEqual(['an']);
});

it('reports an editor that no longer matches the document, once', async () => {
  const { server, an, binh } = await twoPeople(['wxyz'], [0, 2]);
  server.release();
  await settle();
  binh.loseStep();
  await an.type('1');
  await settle();
  await an.type('2');
  await settle();
  expect(binh.errors).toHaveLength(1);
  expect(an.errors).toEqual([]);
});

it('reports an editor that cannot draw cursors after an edit, and gives it no later one', async () => {
  const { server, an, binh } = await twoPeople(['wxyz'], [0, 2]);
  server.release();
  await settle();
  binh.breakCursors();
  await an.type('1');
  await settle();
  await an.type('2');
  await settle();
  expect(binh.errors).toHaveLength(1);
  expect(binh.rows()).toEqual(['wx1yz']);
  expect(an.errors).toEqual([]);
});
