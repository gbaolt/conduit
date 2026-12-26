// @vitest-environment jsdom
import {
  $createCodeNode,
  $isCodeHighlightNode,
  $isCodeNode,
  type CodeNode,
} from '@lexical/code';
import {
  createLexicalComposerContext,
  LexicalComposerContext,
} from '@lexical/react/LexicalComposerContext';
import { act, cleanup, render } from '@testing-library/react';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  HISTORY_MERGE_TAG,
  KEY_ARROW_UP_COMMAND,
  PASTE_TAG,
} from 'lexical';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { $createLayoutContainerNode } from '@/components/editor/blocks/nodes/layout-container-node';
import { $createLayoutItemNode } from '@/components/editor/blocks/nodes/layout-item-node';
import { LayoutPlugin } from '@/components/editor/blocks/plugins/layout-plugin';
import { LazyCodeHighlightPlugin } from '@/components/editor/core/plugins/lazy-code-highlight-plugin';

import { $seedCanvasFromMarkdown } from '../canvas-extension';
import { createServer, openCanvas, settle } from './canvas-editors';

type Person = ReturnType<typeof openCanvas>;
const ctx = createLexicalComposerContext(null, null);

function mountPlugin(
  person: Person,
  {
    localOnly = true,
    claimUncolored = false,
    withLayout = false,
  }: {
    localOnly?: boolean;
    claimUncolored?: boolean;
    withLayout?: boolean;
  } = {}
) {
  return render(
    <LexicalComposerContext.Provider value={[person.binding.editor, ctx]}>
      {withLayout && <LayoutPlugin />}
      <LazyCodeHighlightPlugin
        localOnly={localOnly}
        claimUncolored={claimUncolored}
      />
    </LexicalComposerContext.Provider>
  );
}

afterEach(cleanup);

const coloredCount = (person: Person) =>
  person.binding.editor.read(() => {
    let count = 0;
    for (const node of $getRoot().getAllTextNodes()) {
      if ($isCodeHighlightNode(node) && node.getStyle().includes('--shiki')) {
        count++;
      }
    }
    return count;
  });

const codeNodeOf = () => $getRoot().getChildren().find($isCodeNode) as CodeNode;

const insertAt = (offset: number, text: string) => {
  let left = offset;
  for (const child of codeNodeOf().getChildren()) {
    const size = child.getTextContentSize();
    if (
      'select' in child &&
      !$isElementNode(child) &&
      child.getType() !== 'linebreak' &&
      left <= size
    ) {
      (child as { select: (a: number, b: number) => void }).select(left, left);
      break;
    }
    left -= size;
  }
  const selection = $getSelection();
  if ($isRangeSelection(selection)) selection.insertRawText(text);
};

describe('LazyCodeHighlightPlugin in collaborative canvases', () => {
  it('colors an AI-seeded Markdown draft for its maker and for a later reader', async () => {
    const server = createServer();
    const an = openCanvas(server, 'an', 900_000);
    await settle();
    mountPlugin(an, { localOnly: true, claimUncolored: true });

    an.binding.editor.update(
      () =>
        $seedCanvasFromMarkdown(
          'intro\n\n```js\nconst a = 1;\nconst b = 2;\n```\n\noutro',
          new Map()
        ),
      { discrete: true, tag: HISTORY_MERGE_TAG }
    );

    await vi.waitFor(async () => {
      await settle();
      expect(coloredCount(an)).toBeGreaterThanOrEqual(8);
    }, 20_000);

    const binh = openCanvas(server, 'binh', 100_001);
    await settle();
    mountPlugin(binh, { localOnly: true, claimUncolored: false });
    await settle();
    expect(coloredCount(binh)).toBe(coloredCount(an));
  }, 30_000);

  it('colors an old uncolored canvas once when two writers open it together', async () => {
    const server = createServer();
    const seedAuthor = openCanvas(server, 'seed', 50_000);
    await settle();
    seedAuthor.binding.editor.update(
      () => {
        const block = $createCodeNode('typescript');
        $getRoot().clear().append(block);
        block.selectStart().insertRawText('let a = 1;\nlet b = 2;');
      },
      { discrete: true }
    );
    await settle();
    seedAuthor.leave();
    server.sent.length = 0;

    // Two writers open the uncolored canvas together; only the lowest clientId claims it.
    const an = openCanvas(server, 'an', 100_000);
    const binh = openCanvas(server, 'binh', 900_001);
    await settle();
    mountPlugin(an, { localOnly: true, claimUncolored: true });
    mountPlugin(binh, { localOnly: true, claimUncolored: false });

    await vi.waitFor(async () => {
      await settle();
      expect(coloredCount(an)).toBeGreaterThanOrEqual(8);
      expect(coloredCount(binh)).toBe(coloredCount(an));
    }, 20_000);

    expect(server.sent.filter((who) => who === 'binh')).toEqual([]);
    expect(an.rows()).toEqual(['let a = 1;\nlet b = 2;']);
    expect(binh.rows()).toEqual(['let a = 1;\nlet b = 2;']);
  }, 30_000);

  it('colors a block whose author left before colors were sent on the next opening', async () => {
    const server = createServer();
    const an = openCanvas(server, 'an', 900_000);
    await settle();
    an.binding.editor.update(
      () => {
        const block = $createCodeNode('python');
        $getRoot().clear().append(block);
        block.selectStart().insertRawText('def f():\n  return 1');
      },
      { discrete: true }
    );
    await settle();
    an.leave();

    const binh = openCanvas(server, 'binh', 100_001);
    await settle();
    mountPlugin(binh, { localOnly: true, claimUncolored: true });

    await vi.waitFor(async () => {
      await settle();
      expect(coloredCount(binh)).toBeGreaterThanOrEqual(3);
    }, 20_000);
  }, 30_000);

  it('keeps an idle peer silent on a new code block, and colors paste, language change, undo, and redo', async () => {
    const server = createServer();
    const an = openCanvas(server, 'an', 900_000);
    const binh = openCanvas(server, 'binh', 100_001);
    await settle();
    an.write(['intro']);
    await settle();
    // Binh has the lower clientId and is already open; claimUncolored must not touch An's new block.
    mountPlugin(an, { localOnly: true, claimUncolored: false });
    mountPlugin(binh, { localOnly: true, claimUncolored: true });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 200));
    });
    server.sent.length = 0;

    an.binding.editor.update(
      () => {
        const block = $createCodeNode('javascript');
        $getRoot().append(block);
        block.selectStart().insertRawText('let a = 1;\nlet b = 2;');
      },
      { discrete: true, tag: PASTE_TAG }
    );

    await vi.waitFor(async () => {
      await settle();
      expect(coloredCount(an)).toBeGreaterThanOrEqual(8);
      expect(coloredCount(binh)).toBe(coloredCount(an));
    }, 20_000);
    expect(server.sent.filter((who) => who === 'binh')).toEqual([]);
    expect(an.rows()).toEqual(['intro', 'let a = 1;\nlet b = 2;']);

    // Language change by Binh highlights and syncs to An.
    binh.binding.editor.update(() => codeNodeOf().setLanguage('typescript'), {
      discrete: true,
    });
    await vi.waitFor(async () => {
      await settle();
      expect(coloredCount(an)).toBeGreaterThanOrEqual(8);
      expect(coloredCount(binh)).toBe(coloredCount(an));
    }, 20_000);

    // Undo and redo preserve highlighting and keep both screens matching.
    an.undoManager.stopCapturing();
    const before = an.rows();
    an.binding.editor.update(() => insertAt(10, ' // note'), {
      discrete: true,
    });
    await vi.waitFor(async () => {
      await settle();
      expect(binh.rows()).toEqual(['intro', 'let a = 1; // note\nlet b = 2;']);
    }, 20_000);
    await an.undo();
    await settle();
    await settle();
    expect(an.rows()).toEqual(before);
    expect(binh.rows()).toEqual(before);
    an.undoManager.redo();
    await settle();
    await settle();
    expect(an.rows()).toEqual(['intro', 'let a = 1; // note\nlet b = 2;']);
    expect(binh.rows()).toEqual(an.rows());
  }, 30_000);

  it('inserts a paragraph above on ArrowUp at the start of a code block in a top-level layout', async () => {
    const server = createServer();
    const an = openCanvas(server, 'an', 900_000);
    await settle();
    mountPlugin(an, {
      localOnly: true,
      claimUncolored: true,
      withLayout: true,
    });

    an.binding.editor.update(
      () => {
        const block = $createCodeNode();
        block.append($createTextNode('x'));
        $getRoot()
          .clear()
          .append(
            $createLayoutContainerNode('1fr 1fr').append(
              $createLayoutItemNode().append(block),
              $createLayoutItemNode().append($createParagraphNode())
            ),
            $createParagraphNode()
          );
      },
      { discrete: true }
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300));
    });
    await settle();

    an.binding.editor.update(
      () => {
        $getRoot().getAllTextNodes()[0]!.select(0, 0);
      },
      { discrete: true }
    );
    an.binding.editor.dispatchCommand(
      KEY_ARROW_UP_COMMAND,
      new KeyboardEvent('keydown', { key: 'ArrowUp', cancelable: true })
    );
    await settle();

    const types = an.binding.editor.read(() =>
      $getRoot()
        .getChildren()
        .map((node) => node.getType())
    );
    expect(types).toEqual(['paragraph', 'layout-container', 'paragraph']);
  }, 30_000);
});
