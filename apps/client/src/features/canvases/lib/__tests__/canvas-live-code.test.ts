// @vitest-environment jsdom
import { $createCodeNode } from '@lexical/code';
import { registerCodeHighlighting } from '@lexical/code-shiki';
import {
  $getRoot,
  $getSelection,
  $isRangeSelection,
  type ElementNode,
  type LexicalEditor,
} from 'lexical';
import { describe, expect, it, vi } from 'vitest';

import { tokenizer } from '@/components/editor/plugins/code-highlight-plugin';

import { clientIds, createServer, openCanvas, settle } from './canvas-editors';

const CODE = 'const total = price * count;';

const setUp = (editor: LexicalEditor) =>
  void registerCodeHighlighting(editor, tokenizer);

/** Types as an edit of its own, at an offset in the code. */
function typeAt(
  person: ReturnType<typeof openCanvas>,
  at: number,
  text: string
) {
  person.binding.editor.update(
    () => {
      let left = at;
      const code = $getRoot().getLastChildOrThrow<ElementNode>();
      for (const node of code.getAllTextNodes()) {
        const size = node.getTextContentSize();
        if (left <= size) {
          node.select(left, left);
          break;
        }
        left -= size;
      }
      const selection = $getSelection();
      if ($isRangeSelection(selection)) selection.insertText(text);
    },
    { discrete: true }
  );
}

const nodesOf = ({ binding }: ReturnType<typeof openCanvas>) =>
  binding.editor.read(() =>
    $getRoot()
      .getAllTextNodes()
      .map((node) => node.getTextContent())
  );

async function twoInCode(ids: [number, number]) {
  const server = createServer();
  const an = openCanvas(server, 'an', ids[0], { setUp });
  const binh = openCanvas(server, 'binh', ids[1], { setUp });
  await settle();
  an.write(['intro']);
  an.binding.editor.update(
    () => {
      const block = $createCodeNode('javascript');
      $getRoot().append(block);
      block.selectStart().insertText(CODE);
    },
    { discrete: true }
  );
  await vi.waitFor(async () => {
    await settle();
    expect(nodesOf(an).length).toBeGreaterThan(3);
    expect(nodesOf(binh)).toEqual(nodesOf(an));
  }, 20_000);
  return { server, an, binh };
}

const cases: [
  first: [number, string],
  second: [number, string],
  merged: string,
][] = [
  [[8, '// '], [2, '`'], 'co`nst to// tal = price * count;'],
  [[4, '"'], [10, '"'], 'cons"t tota"l = price * count;'],
  [[6, 'x'], [14, 'y'], 'const xtotal = yprice * count;'],
  [[0, '/* '], [27, ' */'], '/* const total = price * count */;'],
  [[11, '"'], [20, '"'], 'const total" = price "* count;'],
];

describe.each(clientIds)(
  'two edits that cross in a code block (%i, %i)',
  (...ids) => {
    it.each(cases)(
      'keeps the code in order for %j and %j',
      async (first, second, merged) => {
        const { server, an, binh } = await twoInCode(ids);
        server.hold();
        typeAt(an, first[0], first[1]);
        typeAt(binh, second[0], second[1]);
        await settle();
        server.release();
        await settle();
        await settle();
        expect(an.errors).toEqual([]);
        expect(binh.rows()).toEqual(an.rows());
        expect(an.rows()).toEqual(['intro', merged]);
      },
      30_000
    );
  }
);
