// @vitest-environment jsdom
import {
  $createParagraphNode,
  $createRangeSelection,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  type ElementNode,
} from 'lexical';
import { describe, expect, it } from 'vitest';

import { clientIds, settle, twoPeople } from './canvas-editors';

type People = Awaited<ReturnType<typeof twoPeople>>;
type Name = 'an' | 'binh';
type Edit = {
  by: Name;
  row: number;
  at: number;
  does: 'enter' | { type: string } | { bold: number };
};

/** One entry for each row, blank ones too. Stars are around bold text. */
const formatted = ({ binding }: People[Name]) =>
  binding.editor.read(() =>
    $getRoot()
      .getChildren()
      .map((row) =>
        ($isElementNode(row) ? row.getChildren() : [])
          .map((node) => {
            const text = node.getTextContent();
            return $isTextNode(node) && node.hasFormat('bold')
              ? `*${text}*`
              : text;
          })
          .join('')
          .replaceAll('**', '')
      )
  );

function $pointAt(
  row: ElementNode,
  offset: number,
  isStart: boolean
): [key: string, offset: number, type: 'text' | 'element'] {
  let rest = offset;
  for (const node of row.getAllTextNodes()) {
    const size = node.getTextContentSize();
    if (rest < size || (rest === size && !isStart)) {
      return [node.getKey(), rest, 'text'];
    }
    rest -= size;
  }
  return [row.getKey(), row.getChildrenSize(), 'element'];
}

async function run(person: People[Name], { row, at, does }: Edit) {
  const bold = typeof does === 'object' && 'bold' in does ? does.bold : 0;
  person.binding.editor.update(
    () => {
      const node = $getRoot().getChildAtIndex(row);
      if (!$isElementNode(node)) throw new Error(`no row ${row}`);
      const selection = $createRangeSelection();
      selection.anchor.set(...$pointAt(node, at, bold > 0));
      selection.focus.set(...$pointAt(node, at + bold, false));
      $setSelection(selection);
    },
    { discrete: true }
  );
  await settle();
  if (does === 'enter') return person.enter();
  if ('type' in does) return person.type(does.type);
  person.binding.editor.update(
    () => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) selection.formatText('bold');
    },
    { discrete: true }
  );
}

/**
 * Makes the edits in turn, then takes all of them back, the last one first, and makes them again. Twice. Both people
 * have to see the same rows as on the way there.
 */
async function replay(people: People, edits: Edit[]) {
  const { an, binh, server } = people;
  server.release();
  await settle();
  const states = [formatted(an)];
  for (const edit of edits) {
    an.undoManager.stopCapturing();
    binh.undoManager.stopCapturing();
    await run(people[edit.by], edit);
    await settle();
    states.push(formatted(an));
  }
  const check = async (step: string, rows: string[]) => {
    await settle();
    expect([step, formatted(an), formatted(binh)]).toEqual([step, rows, rows]);
  };
  for (const round of [1, 2]) {
    for (let i = edits.length - 1; i >= 0; i--) {
      people[edits[i]!.by].undoManager.undo();
      await check(`undo ${i + 1}, round ${round}`, states[i]!);
    }
    for (let i = 0; i < edits.length; i++) {
      people[edits[i]!.by].undoManager.redo();
      await check(`redo ${i + 1}, round ${round}`, states[i + 1]!);
    }
  }
  expect([...an.errors, ...binh.errors]).toEqual([]);
  return states.at(-1);
}

const enter = (by: Name, row: number, at: number): Edit => {
  return { by, row, at, does: 'enter' };
};
const type = (by: Name, row: number, at: number, text: string): Edit => {
  return { by, row, at, does: { type: text } };
};
const bold = (by: Name, row: number, at: number, length: number): Edit => {
  return { by, row, at, does: { bold: length } };
};

type Case = { name: string; edits: Edit[]; rows: string[] };

describe.each(clientIds)('undo and redo in place (%i, %i)', (...ids) => {
  const expectReplay = async ({ edits, rows }: Case) => {
    const people = await twoPeople(['one two', 'end'], [0, 0], ids);
    expect(await replay(people, edits)).toEqual(rows);
  };

  it.each<Case>([
    {
      name: 'text at the end of a row whose rest went to the next one',
      edits: [enter('an', 1, 2), type('an', 1, 2, 'V')],
      rows: ['one two', 'enV', 'd'],
    },
    {
      name: 'a blank row below two row breaks',
      edits: [enter('an', 1, 1), enter('an', 2, 1), enter('an', 3, 1)],
      rows: ['one two', 'e', 'n', 'd', ''],
    },
    {
      name: 'a bold word in a row that a break made',
      edits: [enter('an', 0, 4), bold('an', 1, 0, 2)],
      rows: ['one ', '*tw*o', 'end'],
    },
  ])('gives one person back the same rows ($name)', expectReplay);

  it.each<Case>([
    {
      name: 'text at the start of a row that the other one split off',
      edits: [enter('an', 1, 2), type('binh', 2, 0, 'QW')],
      rows: ['one two', 'en', 'QWd'],
    },
    {
      name: 'text between two letters that the other one typed',
      edits: [
        enter('an', 1, 2),
        type('binh', 2, 0, 'QW'),
        type('an', 2, 1, 'V'),
      ],
      rows: ['one two', 'en', 'QVWd'],
    },
    {
      name: 'text behind that of the other one in a new row',
      edits: [
        enter('an', 0, 7),
        type('an', 1, 0, 'new'),
        type('binh', 1, 3, 'BEN'),
      ],
      rows: ['one two', 'newBEN', 'end'],
    },
    {
      name: 'a blank row below one that the other one split off',
      edits: [enter('an', 1, 1), enter('binh', 2, 2)],
      rows: ['one two', 'e', 'nd', ''],
    },
  ])('gives two people back the same rows ($name)', expectReplay);

  it.each<Case>([
    {
      name: 'a break inside text that the other one typed',
      edits: [enter('binh', 1, 2), type('an', 1, 1, 'QW'), enter('binh', 1, 2)],
      rows: ['one two', 'eQ', 'Wn', 'd'],
    },
    {
      name: 'a bold letter that a break of the other one moved',
      edits: [bold('binh', 1, 2, 1), enter('an', 1, 1)],
      rows: ['one two', 'e', 'n*d*'],
    },
    {
      name: 'a second bold edit in the same row that was already undone',
      edits: [bold('binh', 0, 0, 1), bold('an', 0, 6, 1)],
      rows: ['*o*ne tw*o*', 'end'],
    },
    {
      name: 'a bold letter between two bold edits in the same row',
      edits: [
        bold('binh', 0, 2, 2),
        bold('an', 0, 5, 1),
        type('binh', 0, 3, 'QW'),
        type('binh', 0, 8, 'V'),
      ],
      rows: ['on*e*QW* *t*w*Vo', 'end'],
    },
    {
      name: 'plain text typed inside a bold word after both undo and redo',
      edits: [bold('an', 0, 5, 2), type('binh', 0, 6, 'V')],
      rows: ['one t*w*V*o*', 'end'],
    },
  ])('knows a letter that someone else brought back ($name)', expectReplay);

  it('makes a row bold again that someone else made again since', () =>
    expectReplay({
      name: '',
      edits: [enter('an', 1, 2), bold('binh', 2, 0, 1)],
      rows: ['one two', 'en', '*d*'],
    }));

  it('puts letters back inside a word that someone made bold at the same moment', async () => {
    const people = await twoPeople(['one two three'], [0, 5], ids);
    const { an, binh, meet } = people;
    await run(an, bold('an', 0, 4, 3));
    await run(binh, type('binh', 0, 5, 'XY'));
    await meet();
    const end = ['one *tXYwo* three'];
    expect(formatted(an)).toEqual(end);

    for (const round of [1, 2]) {
      for (const { undoManager } of [an, binh]) {
        undoManager.undo();
        await settle();
      }
      expect([round, formatted(an)]).toEqual([round, ['one two three']]);
      for (const { undoManager } of [an, binh]) {
        undoManager.redo();
        await settle();
      }
      expect([round, formatted(an), formatted(binh)]).toEqual([
        round,
        end,
        end,
      ]);
    }
  });

  it.each(['turns', 'crossing'] as const)(
    'leaves no empty row when both undo a paste that the other typed in (%s)',
    async (way) => {
      const people = await twoPeople(['top', ''], [0, 0], ids);
      const { an, binh, server } = people;
      server.release();
      await settle();

      const pasted = ['row 0 pasted', 'row 1 pasted', 'row 2 pasted'];
      await an.selectRow(1);
      an.undoManager.stopCapturing();
      an.binding.editor.update(
        () => {
          const selection = $getSelection();
          if ($isRangeSelection(selection)) {
            selection.insertNodes(
              pasted.map((text) =>
                $createParagraphNode().append($createTextNode(text))
              )
            );
          }
        },
        { discrete: true }
      );
      await settle();
      expect(an.rows()).toEqual(['top', ...pasted]);

      binh.undoManager.stopCapturing();
      await run(binh, type('binh', 2, 3, 'BEN'));
      await settle();
      const end = ['top', 'row 0 pasted', 'rowBEN 1 pasted', 'row 2 pasted'];
      expect(an.rows()).toEqual(end);
      expect(binh.rows()).toEqual(end);

      await an.undo();
      await settle();
      expect(an.rows()).toEqual(['top', '', 'BEN']);
      an.undoManager.redo();
      await settle();
      expect(an.rows()).toEqual(end);

      if (way === 'crossing') server.hold();
      await an.undo();
      if (way === 'turns') await settle();
      await binh.undo();
      server.release();
      await settle();
      expect(an.rows()).toEqual(['top', '']);
      expect(binh.rows()).toEqual(['top', '']);

      if (way === 'crossing') server.hold();
      an.undoManager.redo();
      if (way === 'turns') await settle();
      binh.undoManager.redo();
      server.release();
      await settle();
      expect(an.rows()).toEqual(end);
      expect(binh.rows()).toEqual(end);
    }
  );

  it('redoes a multi-row paste into the middle of a row in order', async () => {
    const { an, binh, server } = await twoPeople(
      ['abcdef', 'ghij', 'klm'],
      [0, 3],
      ids
    );
    server.release();
    await settle();

    an.undoManager.stopCapturing();
    an.binding.editor.update(
      () => {
        const selection = $getSelection();
        if ($isRangeSelection(selection)) {
          selection.insertNodes(
            ['P1', 'P2'].map((text) =>
              $createParagraphNode().append($createTextNode(text))
            )
          );
        }
      },
      { discrete: true }
    );
    await settle();
    const afterPaste = ['abcP1', 'P2def', 'ghij', 'klm'];
    expect(an.rows()).toEqual(afterPaste);

    for (let round = 0; round < 3; round++) {
      await an.undo();
      await settle();
      expect(an.rows()).toEqual(['abcdef', 'ghij', 'klm']);
      expect(binh.rows()).toEqual(['abcdef', 'ghij', 'klm']);

      an.undoManager.redo();
      await settle();
      expect(an.rows()).toEqual(afterPaste);
      expect(binh.rows()).toEqual(afterPaste);
    }
  });

  it('keeps a typed row when the other person redoes first and edits inside it', async () => {
    const people = await twoPeople(['top', ''], [0, 0], ids);
    const { an, binh, server } = people;
    server.release();
    await settle();

    const pasted = ['row 0 pasted', 'row 1 pasted', 'row 2 pasted'];
    await an.selectRow(1);
    an.undoManager.stopCapturing();
    an.binding.editor.update(
      () => {
        const selection = $getSelection();
        if ($isRangeSelection(selection)) {
          selection.insertNodes(
            pasted.map((text) =>
              $createParagraphNode().append($createTextNode(text))
            )
          );
        }
      },
      { discrete: true }
    );
    await settle();

    binh.undoManager.stopCapturing();
    await run(binh, type('binh', 2, 3, 'BEN'));
    await settle();

    server.hold();
    await an.undo();
    await binh.undo();
    server.release();
    await settle();
    expect(an.rows()).toEqual(['top', '']);
    expect(binh.rows()).toEqual(['top', '']);

    // Binh redoes first, settles, types more text, then An redoes.
    binh.undoManager.redo();
    await settle();
    expect(an.errors).toEqual([]);
    expect(binh.errors).toEqual([]);
    expect(binh.rows()).toEqual(['top', '', 'BEN']);
    expect(an.rows()).toEqual(['top', '', 'BEN']);

    await run(binh, type('binh', 2, 3, 'NY'));
    await settle();
    expect(binh.rows()).toEqual(['top', '', 'BENNY']);

    an.undoManager.redo();
    await settle();
    expect(an.errors).toEqual([]);
    expect(binh.errors).toEqual([]);
    expect(an.rows()).toEqual([
      'top',
      'row 0 pasted',
      'rowBEN 1 pastedNY',
      'row 2 pasted',
    ]);
    expect(binh.rows()).toEqual(an.rows());
  });

  it('preserves bold text in a waiting row when the anchor row returns', async () => {
    const people = await twoPeople(['top', ''], [0, 0], ids);
    const { an, binh, server } = people;
    server.release();
    await settle();

    const pasted = ['row 0 pasted', 'row 1 pasted', 'row 2 pasted'];
    await an.selectRow(1);
    an.undoManager.stopCapturing();
    an.binding.editor.update(
      () => {
        const selection = $getSelection();
        if ($isRangeSelection(selection)) {
          selection.insertNodes(
            pasted.map((text) =>
              $createParagraphNode().append($createTextNode(text))
            )
          );
        }
      },
      { discrete: true }
    );
    await settle();

    binh.undoManager.stopCapturing();
    await run(binh, type('binh', 2, 3, 'BEN'));
    await settle();
    binh.undoManager.stopCapturing();
    await run(binh, bold('binh', 2, 4, 1));
    await settle();
    expect(formatted(binh)).toEqual([
      'top',
      'row 0 pasted',
      'rowB*E*N 1 pasted',
      'row 2 pasted',
    ]);

    server.hold();
    await an.undo();
    await binh.undo();
    await binh.undo();
    server.release();
    await settle();
    expect(an.rows()).toEqual(['top', '']);

    binh.undoManager.redo();
    await settle();
    binh.undoManager.redo();
    await settle();
    expect(formatted(binh)).toEqual(['top', '', 'B*E*N']);

    an.undoManager.redo();
    await settle();
    expect(an.errors).toEqual([]);
    expect(binh.errors).toEqual([]);
    expect(formatted(an)).toEqual([
      'top',
      'row 0 pasted',
      'rowB*E*N 1 pasted',
      'row 2 pasted',
    ]);
    expect(formatted(binh)).toEqual(formatted(an));
  });

  it('keeps a spared row alive when the other person backspaces to retype', async () => {
    const people = await twoPeople(['top', ''], [0, 0], ids);
    const { an, binh, server } = people;
    server.release();
    await settle();

    const pasted = ['row 0 pasted', 'row 1 pasted', 'row 2 pasted'];
    await an.selectRow(1);
    an.undoManager.stopCapturing();
    an.binding.editor.update(
      () => {
        const selection = $getSelection();
        if ($isRangeSelection(selection)) {
          selection.insertNodes(
            pasted.map((text) =>
              $createParagraphNode().append($createTextNode(text))
            )
          );
        }
      },
      { discrete: true }
    );
    await settle();

    binh.undoManager.stopCapturing();
    await run(binh, type('binh', 2, 3, 'BEN'));
    await settle();

    await an.undo();
    await settle();
    expect(an.rows()).toEqual(['top', '', 'BEN']);

    // Binh backspaces "BEN" one letter at a time and retypes "new".
    binh.caret(1, 3);
    for (let i = 0; i < 3; i++) {
      await binh.backspace();
      await settle();
    }
    expect(binh.rows()).toEqual(['top', '', '']);
    await binh.type('new');
    await settle();
    expect(an.rows()).toEqual(['top', '', 'new']);
    expect(binh.rows()).toEqual(['top', '', 'new']);
  });
});
