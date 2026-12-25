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
const LONG_CODE = 'const total = price * count + tax("a b", 12); // note';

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

async function twoInCode(ids: [number, number], text = CODE, intro = 'intro') {
  const server = createServer();
  const an = openCanvas(server, 'an', ids[0], { setUp });
  const binh = openCanvas(server, 'binh', ids[1], { setUp });
  await settle();
  an.write([intro]);
  an.binding.editor.update(
    () => {
      const block = $createCodeNode('javascript');
      $getRoot().append(block);
      block.selectStart().insertText(text);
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

/** Each of these moves as many old letters on one side of the crossing as on the other. */
const evenCases: typeof cases = [
  [
    [29, '`'],
    [38, ' '],
    'const total = price * count +` tax("a b ", 12); // note',
  ],
  [
    [24, '7'],
    [14, '`'],
    'const total = `price * co7unt + tax("a b", 12); // note',
  ],
  [
    [25, 'x'],
    [17, '// '],
    'const total = pri// ce * couxnt + tax("a b", 12); // note',
  ],
  [
    [16, '/*'],
    [25, 'x'],
    'const total = pr/*ice * couxnt + tax("a b", 12); // note',
  ],
];

/** Each of these takes several repairs, and by the last one Yjs has discarded what the deleted text said. */
const longCases: typeof cases = [
  [
    [36, '/*'],
    [12, '`'],
    'const total `= price * count + tax("a/* b", 12); // note',
  ],
  [
    [35, '('],
    [12, '`'],
    'const total `= price * count + tax("(a b", 12); // note',
  ],
  [
    [43, '// '],
    [41, '`'],
    'const total = price * count + tax("a b", `12// ); // note',
  ],
];

describe.each(clientIds)(
  'two edits that cross in a code block (%i, %i)',
  (...ids) => {
    it.each([
      ...cases.map((one) => [...one, CODE] as const),
      ...evenCases.map((one) => [...one, LONG_CODE] as const),
      ...longCases.map((one) => [...one, LONG_CODE] as const),
    ])(
      'keeps the code in order for %j and %j',
      async (first, second, merged, text) => {
        const { server, an, binh } = await twoInCode(ids, text);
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

    it('keeps the old code in order for the one who hears of the other edit first', async () => {
      const [first, second] = longCases[0]!;
      const { server, an, binh } = await twoInCode(ids, LONG_CODE);
      server.hold();
      typeAt(an, first[0], first[1]);
      typeAt(binh, second[0], second[1]);
      await settle();
      server.deliver('binh');
      await settle();
      expect(binh.errors).toEqual([]);
      // What An typed goes to its place once An's own repair arrives.
      const old = binh.rows()[1]!.replace(first[1], '').replace(second[1], '');
      expect(old).toBe(LONG_CODE);
    }, 30_000);

    it('keeps the code in order below a long paragraph', async () => {
      const [first, second, merged] = evenCases[0]!;
      const intro = 'a'.repeat(3000);
      const { server, an, binh } = await twoInCode(ids, LONG_CODE, intro);
      server.hold();
      typeAt(an, first[0], first[1]);
      typeAt(binh, second[0], second[1]);
      await settle();
      server.release();
      await settle();
      await settle();
      expect(binh.rows()[1]).toBe(an.rows()[1]);
      expect(an.rows()[1]).toBe(merged);
    }, 30_000);

    it('keeps a line break after text that a highlight rewrite moved', async () => {
      const { server, an, binh } = await twoInCode(ids, 'let a = 1;');
      server.hold();
      an.binding.editor.update(
        () => {
          const code = $getRoot().getLastChildOrThrow<ElementNode>();
          code.selectEnd().insertRawText('\nlet b = 2;');
        },
        { discrete: true }
      );
      typeAt(binh, 0, '/* ');
      await settle();
      server.release();
      await settle();
      await settle();
      expect(an.errors).toEqual([]);
      expect(binh.errors).toEqual([]);
      expect(binh.rows()).toEqual(an.rows());
      expect(an.rows()[1]).toBe('/* let a = 1;\nlet b = 2;');
    }, 30_000);

    it('keeps multiple blank lines after text that a highlight rewrite moved', async () => {
      const { server, an, binh } = await twoInCode(ids, 'let a = 1;');
      server.hold();
      an.binding.editor.update(
        () => {
          const code = $getRoot().getLastChildOrThrow<ElementNode>();
          code.selectEnd().insertRawText('\n\nlet b = 2;');
        },
        { discrete: true }
      );
      typeAt(binh, 0, '/* ');
      await settle();
      server.release();
      await settle();
      await settle();
      expect(an.errors).toEqual([]);
      expect(binh.errors).toEqual([]);
      expect(binh.rows()).toEqual(an.rows());
      expect(an.rows()[1]).toBe('/* let a = 1;\n\nlet b = 2;');
    }, 30_000);
  }
);
