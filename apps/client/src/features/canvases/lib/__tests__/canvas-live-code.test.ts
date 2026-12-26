// @vitest-environment jsdom
import { $createCodeNode, $isCodeNode } from '@lexical/code';
import {
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  COLLABORATION_TAG,
  type ElementNode,
  HISTORIC_TAG,
  HISTORY_MERGE_TAG,
  type LexicalEditor,
  type NodeKey,
} from 'lexical';
import { describe, expect, it, vi } from 'vitest';

import { registerLocalCodeHighlighting } from '@/components/editor/plugins/code-highlight-plugin';

import { clientIds, createServer, openCanvas, settle } from './canvas-editors';

const CODE = 'const total = price * count;';
const LONG_CODE = 'const total = price * count + tax("a b", 12); // note';

const trackLocalBlocks = (editor: LexicalEditor) => {
  const localKeys = new Set<NodeKey>();
  editor.registerUpdateListener(
    ({ dirtyElements, dirtyLeaves, editorState, tags }) => {
      if (
        tags.has(COLLABORATION_TAG) ||
        tags.has(HISTORIC_TAG) ||
        tags.has(HISTORY_MERGE_TAG)
      ) {
        return;
      }
      editorState.read(() => {
        for (const key of [...dirtyElements.keys(), ...dirtyLeaves]) {
          let node = $getNodeByKey(key);
          while (node) {
            if ($isCodeNode(node)) {
              localKeys.add(node.getKey());
              break;
            }
            node = node.getParent();
          }
        }
      });
    }
  );
  return localKeys;
};

const setUp = (editor: LexicalEditor) => {
  const localKeys = trackLocalBlocks(editor);
  registerLocalCodeHighlighting(editor, localKeys);
};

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

    it('does not write highlighting from an idle peer when one person types a code block', async () => {
      const server = createServer();
      const an = openCanvas(server, 'an', ids[0]);
      const binh = openCanvas(server, 'binh', ids[1]);
      const anLocalKeys = trackLocalBlocks(an.binding.editor);
      const binhLocalKeys = trackLocalBlocks(binh.binding.editor);
      await settle();
      an.write(['intro']);
      await settle();
      server.sent.length = 0;

      // Both browsers receive the unhighlighted code block before the lazy highlighter mounts.
      an.binding.editor.update(
        () => {
          const block = $createCodeNode('javascript');
          $getRoot().append(block);
          block.selectStart().insertText('let a = 1;');
        },
        { discrete: true }
      );
      await settle();

      // Now the highlighter mounts on both browsers while An continues typing line 2.
      server.hold();
      registerLocalCodeHighlighting(an.binding.editor, anLocalKeys);
      registerLocalCodeHighlighting(binh.binding.editor, binhLocalKeys);
      await vi.waitFor(() => {
        expect(nodesOf(an).length).toBeGreaterThan(3);
      }, 20_000);
      an.binding.editor.update(
        () => {
          const selection = $getSelection();
          if ($isRangeSelection(selection)) {
            selection.insertLineBreak();
            selection.insertText('let b = 2;');
          }
        },
        { discrete: true }
      );
      await settle();
      server.release();
      await settle();
      await settle();

      expect(server.sent.filter((who) => who === 'binh')).toEqual([]);
      expect(an.rows()).toEqual(['intro', 'let a = 1;\nlet b = 2;']);
      expect(binh.rows()).toEqual(['intro', 'let a = 1;\nlet b = 2;']);

      typeAt(binh, 'let a = 1;'.length, ' // ben');
      await vi.waitFor(async () => {
        await settle();
        expect(an.rows()).toEqual(['intro', 'let a = 1; // ben\nlet b = 2;']);
        expect(nodesOf(an)).toEqual(nodesOf(binh));
      }, 20_000);
    }, 30_000);
  }
);
