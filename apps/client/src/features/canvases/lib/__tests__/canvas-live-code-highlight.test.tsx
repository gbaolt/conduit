// @vitest-environment jsdom
import { $createCodeNode, $isCodeNode, type CodeNode } from '@lexical/code';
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
  $isTextNode,
  type ElementNode,
  FORMAT_TEXT_COMMAND,
  HISTORY_MERGE_TAG,
  KEY_ARROW_UP_COMMAND,
  KEY_TAB_COMMAND,
} from 'lexical';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { excludeCodeTrigger } from '@/components/editor/nodes/code-block-node';
import { $createLayoutContainerNode } from '@/components/editor/nodes/layout-container-node';
import { $createLayoutItemNode } from '@/components/editor/nodes/layout-item-node';
import { LayoutPlugin } from '@/components/editor/plugins/layout-plugin';
import { LazyCodeHighlightPlugin } from '@/components/editor/plugins/lazy-code-highlight-plugin';

import { $seedCanvasFromMarkdown } from '../canvas-extension';
import { createServer, openCanvas, settle } from './canvas-editors';

type Person = ReturnType<typeof openCanvas>;

const composerCtx = createLexicalComposerContext(null, null);

class FakeHighlight extends Set<Range> {}

let fakeRegistry: Map<string, FakeHighlight>;

beforeEach(() => {
  fakeRegistry = new Map();
  Object.defineProperty(globalThis, 'Highlight', {
    value: FakeHighlight,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'CSS', {
    value: { highlights: fakeRegistry },
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  cleanup();
  document.getElementById('conduit-shiki-highlights')?.remove();
});

function mountPlugin(person: Person) {
  const rootEl = document.createElement('div');
  document.body.append(rootEl);
  person.binding.editor.setRootElement(rootEl);
  const rendered = render(
    <LexicalComposerContext.Provider
      value={[person.binding.editor, composerCtx]}
    >
      <LayoutPlugin />
      <LazyCodeHighlightPlugin localOnly />
    </LexicalComposerContext.Provider>
  );
  return {
    unmount() {
      rendered.unmount();
      person.binding.editor.setRootElement(null);
      rootEl.remove();
    },
  };
}

function paintedRangesFor(person: Person): number {
  const rootEl = person.binding.editor.getRootElement();
  if (!rootEl) return 0;
  let count = 0;
  for (const hl of fakeRegistry.values()) {
    for (const range of hl) {
      if (rootEl.contains(range.startContainer)) count++;
    }
  }
  return count;
}

async function waitForShiki(ms = 600) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
  await settle();
}

const SRC = 'let a = 1;\nlet b = 2;';

function insertInCode(person: Person, off: number, text: string) {
  person.binding.editor.update(
    () => {
      const code = $getRoot().getChildren().find($isCodeNode) as CodeNode;
      let left = off;
      for (const n of code.getChildren()) {
        const s = n.getTextContentSize();
        if (
          'select' in n &&
          !$isElementNode(n) &&
          n.getType() !== 'linebreak' &&
          left <= s
        ) {
          (n as unknown as { select: (a: number, b: number) => void }).select(
            left,
            left
          );
          break;
        }
        left -= s;
      }
      const sel = $getSelection();
      if ($isRangeSelection(sel)) sel.insertRawText(text);
    },
    { discrete: true }
  );
}

describe('LazyCodeHighlightPlugin local CSS highlighting', () => {
  it('colors an AI-draft Markdown canvas for its maker and a later viewer without writing to Yjs', async () => {
    const server = createServer();
    const maker = openCanvas(server, 'maker', 100);
    await settle();

    const mMaker = mountPlugin(maker);
    maker.binding.editor.update(
      () => {
        $seedCanvasFromMarkdown(
          'Intro\n\n```ts\nconst x = 1;\nconst y = 2;\n```',
          new Map()
        );
      },
      { discrete: true, tag: HISTORY_MERGE_TAG }
    );
    await vi.waitFor(
      async () => {
        await settle();
        expect(paintedRangesFor(maker)).toBeGreaterThan(0);
      },
      { timeout: 10_000 }
    );
    expect(maker.rows()[1]).toBe('const x = 1;\nconst y = 2;');

    // A later viewer opens the canvas (non-editable) and sees colors with 0 Yjs writes.
    server.sent.length = 0;
    const viewer = openCanvas(server, 'viewer', 200);
    viewer.binding.editor.setEditable(false);
    await settle();
    const mViewer = mountPlugin(viewer);
    await waitForShiki();

    expect(paintedRangesFor(viewer)).toBeGreaterThan(0);
    expect(server.sent).toEqual([]);
    expect(viewer.undoManager.undoStack).toHaveLength(0);

    // Light and dark CSS highlight rules were registered.
    const cssText =
      document.getElementById('conduit-shiki-highlights')?.textContent ?? '';
    expect(cssText).toContain(':root.dark');
    expect(cssText).toContain('::highlight(shiki-');

    mViewer.unmount();
    mMaker.unmount();
    viewer.leave();
    maker.leave();
  }, 30_000);

  it('colors an old uncolored canvas for two writers opening simultaneously with 0 Yjs writes and 0 line-break jumps', async () => {
    for (let run = 0; run < 10; run++) {
      const server = createServer();
      const seed = openCanvas(server, 'seed', 50);
      await settle();
      seed.binding.editor.update(
        () => {
          const code = $createCodeNode('typescript');
          $getRoot()
            .clear()
            .append(
              $createParagraphNode().append($createTextNode('intro')),
              code,
              $createParagraphNode().append($createTextNode('outro'))
            );
          code.selectStart().insertRawText(SRC);
        },
        { discrete: true }
      );
      await settle();
      seed.leave();
      server.sent.length = 0;

      const an = openCanvas(server, 'an', 100);
      const binh = openCanvas(server, 'binh', 200);
      await settle();
      server.hold();

      const mAn = mountPlugin(an);
      const mBinh = mountPlugin(binh);
      if (run % 2 === 1) {
        insertInCode(binh, 10, '\nlet c = 3;');
      }
      await waitForShiki(150);
      server.release();
      await waitForShiki(150);

      const want = run % 2 === 1 ? 'let a = 1;\nlet c = 3;\nlet b = 2;' : SRC;
      expect(an.rows()[1]).toBe(want);
      expect(binh.rows()[1]).toBe(want);
      expect(paintedRangesFor(an)).toBeGreaterThan(0);
      expect(paintedRangesFor(binh)).toBeGreaterThan(0);
      if (run % 2 === 0) expect(server.sent).toEqual([]);

      mAn.unmount();
      mBinh.unmount();
      an.leave();
      binh.leave();
    }
  }, 30_000);

  it('keeps the caret in a paragraph and leaves undo empty when coloring an uncolored canvas', async () => {
    const server = createServer();
    const seed = openCanvas(server, 'seed', 50);
    await settle();
    seed.binding.editor.update(
      () => {
        const code = $createCodeNode('typescript');
        $getRoot()
          .clear()
          .append(
            $createParagraphNode().append($createTextNode('intro')),
            code,
            $createParagraphNode().append($createTextNode('outro'))
          );
        code.selectStart().insertRawText(SRC);
      },
      { discrete: true }
    );
    await settle();
    seed.leave();
    server.sent.length = 0;

    const person = openCanvas(server, 'p', 1000);
    await settle();
    person.binding.editor.update(
      () => {
        ($getRoot().getFirstChildOrThrow() as ElementNodeLike).selectEnd();
      },
      { discrete: true }
    );

    const mounted = mountPlugin(person);
    await waitForShiki();

    const caretBlock = person.binding.editor.getEditorState().read(() => {
      const sel = $getSelection();
      return $isRangeSelection(sel)
        ? `${sel.anchor.getNode().getTopLevelElement()?.getType()}@${sel.anchor.offset}`
        : 'none';
    });
    expect(caretBlock).toBe('paragraph@5');
    expect(person.undoManager.undoStack).toHaveLength(0);
    expect(paintedRangesFor(person)).toBeGreaterThan(0);
    expect(server.sent).toEqual([]);

    // Pressing Ctrl+Z right after opening changes nothing and keeps colors.
    await person.undo();
    await settle();
    expect(person.rows()).toEqual(['intro', SRC, 'outro']);
    expect(paintedRangesFor(person)).toBeGreaterThan(0);

    mounted.unmount();
    person.leave();
  }, 30_000);

  it('colors a block whose author left immediately and handles two concurrent editors without moving line breaks', async () => {
    for (let run = 0; run < 10; run++) {
      const server = createServer();
      const author = openCanvas(server, 'author', 100);
      const peer = openCanvas(server, 'peer', 200);
      await settle();

      const mAuthor = mountPlugin(author);
      const mPeer = mountPlugin(peer);

      author.binding.editor.update(
        () => {
          const code = $createCodeNode('typescript');
          $getRoot().clear().append(code);
          code.selectStart().insertRawText(SRC);
        },
        { discrete: true }
      );
      await settle();

      // Both edit concurrently before leaving / settling.
      server.hold();
      insertInCode(author, 10, '\nlet c = 3;');
      insertInCode(peer, 9, '9');
      await settle();
      // Author leaves immediately.
      mAuthor.unmount();
      author.leave();
      server.release();
      await waitForShiki(150);

      expect(peer.rows()[0]).toBe('let a = 19;\nlet c = 3;\nlet b = 2;');
      expect(paintedRangesFor(peer)).toBeGreaterThan(0);

      mPeer.unmount();
      peer.leave();
    }
  }, 30_000);

  it('keeps ArrowUp in a top-level column layout and Tab inside plain code blocks working', async () => {
    const server = createServer();
    const person = openCanvas(server, 'an', 100);
    await settle();
    const mounted = mountPlugin(person);

    person.binding.editor.update(
      () => {
        const code = $createCodeNode('typescript');
        code.append($createTextNode('const a = 1;'));
        const left = $createLayoutItemNode().append(code);
        const right = $createLayoutItemNode().append(
          $createParagraphNode().append($createTextNode('right'))
        );
        const layout = $createLayoutContainerNode('1fr 1fr').append(
          left,
          right
        );
        $getRoot().clear().append(layout);
        code.selectStart();
      },
      { discrete: true }
    );
    await waitForShiki();

    // Tab indents without throwing on plain TextNode children.
    person.binding.editor.dispatchCommand(
      KEY_TAB_COMMAND,
      new KeyboardEvent('keydown', { key: 'Tab', cancelable: true })
    );
    await settle();
    expect(
      person.binding.editor
        .getEditorState()
        .read(() => $getRoot().getTextContent())
    ).toContain('\tconst a = 1;');

    // Move caret back to start of code block and press ArrowUp -> inserts paragraph above layout.
    person.binding.editor.update(
      () => {
        const layout = $getRoot().getFirstChildOrThrow<ElementNode>();
        const firstCol = layout.getFirstChild<ElementNode>()!;
        const code = firstCol.getFirstChild() as CodeNode;
        code.selectStart();
      },
      { discrete: true }
    );
    person.binding.editor.dispatchCommand(
      KEY_ARROW_UP_COMMAND,
      new KeyboardEvent('keydown', { key: 'ArrowUp', cancelable: true })
    );
    await settle();

    const topTypes = person.binding.editor.getEditorState().read(() =>
      $getRoot()
        .getChildren()
        .map((n) => n.getType())
    );
    expect(topTypes[0]).toBe('paragraph');
    expect(topTypes[1]).toBe('layout-container');

    mounted.unmount();
    person.leave();
  }, 30_000);

  it('preserves space and tab indentation on Enter and blocks text features inside code', async () => {
    const server = createServer();
    const person = openCanvas(server, 'an', 100);
    await settle();
    const mounted = mountPlugin(person);

    person.binding.editor.update(
      () => {
        const code = $createCodeNode('typescript');
        $getRoot().clear().append(code);
        code.selectStart().insertRawText('  one();');
      },
      { discrete: true }
    );
    await waitForShiki(150);

    // Enter after space-indented line preserves leading spaces.
    person.binding.editor.update(
      () => {
        const sel = $getSelection();
        if ($isRangeSelection(sel)) {
          sel.insertParagraph();
          sel.insertText('two();');
        }
      },
      { discrete: true }
    );
    await settle();
    expect(person.rows()[0]).toBe('  one();\n  two();');

    // Ctrl+B inside code does not store bold format, and typeahead triggers are suppressed.
    let triggerCalled = false;
    const guarded = excludeCodeTrigger(() => {
      triggerCalled = true;
      return { leadOffset: 0, matchingString: 'a', replaceableString: '@a' };
    });
    person.binding.editor.update(
      () => {
        const code = $getRoot().getFirstChild() as CodeNode;
        const first = code.getFirstChild();
        if ($isTextNode(first)) first.select(2, 5);
      },
      { discrete: true }
    );
    person.binding.editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold');
    await settle();
    const formats = person.binding.editor.getEditorState().read(() => {
      expect(guarded('@a', person.binding.editor)).toBeNull();
      const code = $getRoot().getFirstChild() as CodeNode;
      return code
        .getChildren()
        .map((n) => ($isTextNode(n) ? n.getFormat() : 0));
    });
    expect(triggerCalled).toBe(false);
    expect(formats.every((f) => f === 0)).toBe(true);

    // Typed emoji stays plain text (no EmojiNode) inside a code block.
    person.binding.editor.update(
      () => {
        const code = $getRoot().getFirstChild() as CodeNode;
        code.selectEnd().insertText(' 🎉');
      },
      { discrete: true }
    );
    await settle();
    const childTypes = person.binding.editor
      .getEditorState()
      .read(() =>
        ($getRoot().getFirstChild() as CodeNode)
          .getChildren()
          .map((n) => n.getType())
      );
    expect(childTypes).not.toContain('emoji');

    mounted.unmount();
    person.leave();
  }, 30_000);

  it('keeps concurrent Tab and Enter in order, adds no undo step on no-op Shift+Tab, and keeps plain text after leaving code', async () => {
    const server = createServer();
    const an = openCanvas(server, 'an', 100_001);
    const binh = openCanvas(server, 'binh', 900_000);
    await settle();
    const mAn = mountPlugin(an);
    const mBinh = mountPlugin(binh);

    an.binding.editor.update(
      () => {
        const code = $createCodeNode('typescript');
        $getRoot().clear().append(code);
        code.selectStart().insertRawText('let a = 1;\nlet b = 2;');
      },
      { discrete: true }
    );
    await waitForShiki(150);

    // Shift+Tab with nothing to outdent adds 0 undo steps.
    an.undoManager.stopCapturing();
    const beforeShiftTab = an.undoManager.undoStack.length;
    an.binding.editor.update(
      () => {
        const first = ($getRoot().getFirstChild() as CodeNode).getFirstChild();
        if ($isTextNode(first)) first.select(4, 4);
      },
      { discrete: true }
    );
    an.binding.editor.dispatchCommand(
      KEY_TAB_COMMAND,
      new KeyboardEvent('keydown', {
        key: 'Tab',
        shiftKey: true,
        cancelable: true,
      })
    );
    await settle();
    expect(an.undoManager.undoStack.length).toBe(beforeShiftTab);

    // Concurrent Tab mid-line and Enter at end of line keep the line break after "a = 1;".
    server.hold();
    an.binding.editor.dispatchCommand(
      KEY_TAB_COMMAND,
      new KeyboardEvent('keydown', { key: 'Tab', cancelable: true })
    );
    binh.binding.editor.update(
      () => {
        const first = ($getRoot().getFirstChild() as CodeNode).getFirstChild();
        if ($isTextNode(first)) {
          first.select(10, 10);
          const sel = $getSelection();
          if ($isRangeSelection(sel)) {
            sel.insertParagraph();
            sel.insertText('NEW');
          }
        }
      },
      { discrete: true }
    );
    await settle();
    server.release();
    await waitForShiki(150);

    expect(an.rows()[0]).toBe('let \ta = 1;\nNEW\nlet b = 2;');
    expect(binh.rows()[0]).toBe('let \ta = 1;\nNEW\nlet b = 2;');

    // Turning the code block into a paragraph leaves plain TextNodes where bold works.
    an.binding.editor.update(
      () => {
        const code = $getRoot().getFirstChild() as CodeNode;
        code.collapseAtStart();
      },
      { discrete: true }
    );
    await settle();
    an.binding.editor.update(
      () => {
        const p = $getRoot().getFirstChild() as ElementNode;
        const first = p.getFirstChild();
        if ($isTextNode(first)) first.select(0, 3);
      },
      { discrete: true }
    );
    an.binding.editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold');
    await settle();
    const firstFormat = an.binding.editor.getEditorState().read(() => {
      const p = $getRoot().getFirstChild() as ElementNode;
      const first = p.getFirstChild();
      return $isTextNode(first) ? first.getFormat() : 0;
    });
    expect(firstFormat).toBe(1);

    mAn.unmount();
    mBinh.unmount();
    an.leave();
    binh.leave();
  }, 30_000);
});

type ElementNodeLike = { selectEnd: () => void };
