// @vitest-environment jsdom
import { $createHeadingNode } from '@lexical/rich-text';
import {
  $createParagraphNode,
  $getRoot,
  type ElementNode,
  type RangeSelection,
} from 'lexical';
import { describe, expect, it } from 'vitest';

import { clientIds, createServer, openCanvas, settle } from './canvas-editors';

const ROWS = ['abcdef', 'gh', 'ijkl'];

/** Each step names a row, and for most of them where in that row: `cut 1 2-4`. */
const steps: Record<
  string,
  (row: ElementNode, select: () => RangeSelection, text: string) => void
> = {
  split: (_, select) => void select().insertParagraph(),
  cut: (_, select) => select().removeText(),
  type: (_, select, text) => select().insertText(text),
  bold: (_, select) => select().formatText('bold'),
  join: (row) => {
    row.getPreviousSibling<ElementNode>()!.append(...row.getChildren());
    row.remove();
  },
  heading: (row) => {
    const isHeading = row.getType() === 'heading';
    row.replace(
      isHeading ? $createParagraphNode() : $createHeadingNode('h2'),
      true
    );
  },
};

function selectIn(row: ElementNode, start: number, end: number) {
  const selection = row.selectStart();
  const texts = row.getAllTextNodes();
  const pointAt = (offset: number) => {
    let rest = offset;
    for (const text of texts) {
      const size = text.getTextContentSize();
      if (rest <= size) return [text.getKey(), rest] as const;
      rest -= size;
    }
    throw new Error(`no offset ${offset} in "${row.getTextContent()}"`);
  };
  if (texts.length > 0) {
    selection.anchor.set(...pointAt(start), 'text');
    selection.focus.set(...pointAt(end), 'text');
  }
  return selection;
}

/** Plays a story such as `held, an split 0 2, binh receives, meet, an undo`, and then everyone undoes what is left. */
async function play(story: string, ids: readonly number[]) {
  const [mode, ...lines] = story.split(', ');
  const server = createServer();
  const names = ['an', 'binh', 'chi'];
  const people = names.map((name, i) =>
    openCanvas(server, name, [...ids, 500_002][i]!)
  );
  await settle();
  people[0]!.write(ROWS);
  await settle();
  for (const person of people) person.undoManager.clear();
  if (mode === 'held') server.hold();
  for (const line of lines) {
    const [name, action, at, ...rest] = line.split(' ');
    const person = people[names.indexOf(name!)]!;
    if (name === 'meet') server.release();
    else if (action === 'receives') server.deliver(name!);
    else if (action === 'undo') await person.undo();
    else if (action === 'redo') person.undoManager.redo();
    else {
      const [start = 0, end = start] = (rest[0] ?? '0').split('-').map(Number);
      person.undoManager.stopCapturing();
      person.binding.editor.update(
        () => {
          const row = $getRoot().getChildAtIndex<ElementNode>(Number(at))!;
          const select = () => selectIn(row, start, end);
          steps[action!]!(row, select, rest[1] ?? '');
        },
        { discrete: true }
      );
    }
    await settle();
  }
  for (const person of people) {
    while (person.undoManager.undoStack.length > 0) {
      await person.undo();
      await settle();
    }
  }
  for (const person of people) {
    expect(person.errors).toEqual([]);
    expect(person.rows()).toEqual(ROWS);
  }
}

describe.each(clientIds)('everyone undoes everything (%i, %i)', (...ids) => {
  it.each([
    [
      'a split whose new row someone else joined back',
      'online, an split 2 1, binh join 3, binh undo, an undo',
    ],
    [
      'a split whose new row became a heading',
      'online, chi split 2 0, binh heading 3, chi undo, binh undo',
    ],
    [
      'a letter that someone else cut with the text around it',
      'online, an type 0 3 A, binh cut 0 2-5, an undo, binh undo',
    ],
    [
      'a cut in a row that someone joined',
      'online, chi join 2, binh cut 1 2-4, chi undo, binh undo',
    ],
    [
      'a letter in a row that someone else split off',
      'online, binh split 1 2, an type 2 0 A, binh undo, an undo',
    ],
    [
      'a letter that its author redid and undid after the cut',
      'online, an type 0 3 A, binh cut 0 2-5, an undo, an redo, an undo, binh undo',
    ],
    [
      'rows that an emptied redo stack let go',
      'held, binh bold 2 2-4, binh cut 0 4-6, an receives, an split 0 2, binh type 2 3 A, binh receives, binh redo, an join 2, binh undo, an receives, an type 2 2 B, binh receives, an join 2, binh bold 0 1-2, binh split 2 5, binh bold 1 3-4, meet, binh undo, binh undo, an undo, binh undo, binh undo, an undo, an undo, an undo',
    ],
    [
      'crossing edits after a joined row',
      'held, an join 1, an bold 0 2-3, an redo, an join 1, binh bold 1 1-2, an cut 0 6-7, binh split 2 1, an cut 0 7-10, an cut 0 0-1, binh type 0 1 A, binh receives, binh receives, an redo, meet, binh undo, binh undo, an undo, an undo, an undo, an undo, an undo, an undo',
    ],
  ])('%s', (_, story) => play(story, ids));
});
