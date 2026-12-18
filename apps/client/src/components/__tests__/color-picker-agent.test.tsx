// @vitest-environment jsdom
import { $getSelectionStyleValueForProperty } from '@lexical/selection';
import { cleanup, render } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  createEditor,
  type LexicalEditor,
} from 'lexical';
import { afterEach, describe, expect, it } from 'vitest';

import { ToolbarProvider } from '@/components/editor/context/toolbar-provider';
import { FontBackgroundToolbarPlugin } from '@/components/editor/plugins/toolbar/font-background-toolbar-plugin';
import { FontColorToolbarPlugin } from '@/components/editor/plugins/toolbar/font-color-toolbar-plugin';

const agent = createAgent();

afterEach(cleanup);

const named = () =>
  agent
    .snapshot()
    .filter(
      (entry) =>
        !entry.offPage &&
        entry.component !== 'more' &&
        entry.component !== 'closed'
    );

function editorWithSelectedText() {
  const editor = createEditor({
    onError: (error) => {
      throw error;
    },
  });
  editor.update(
    () => {
      const text = $createTextNode('Release notes');
      $getRoot().append($createParagraphNode().append(text));
      text.select(0, text.getTextContentSize());
    },
    { discrete: true }
  );
  return editor;
}

function selectionStyle(editor: LexicalEditor, property: string) {
  return editor.getEditorState().read(() => {
    const selection = $getSelection();
    return $isRangeSelection(selection)
      ? $getSelectionStyleValueForProperty(selection, property)
      : '';
  });
}

function Toolbar({ editor }: { editor: LexicalEditor }) {
  return (
    <ToolbarProvider
      activeEditor={editor}
      $updateToolbar={() => {}}
      blockType="paragraph"
      setBlockType={() => {}}
      showModal={() => {}}
    >
      <FontColorToolbarPlugin />
      <FontBackgroundToolbarPlugin />
    </ToolbarProvider>
  );
}

describe('editor color pickers seen by the agent bridge', () => {
  it('names both pickers and sets the color the editor applies', async () => {
    const editor = editorWithSelectedText();
    render(<Toolbar editor={editor} />);

    const components = named();
    for (const entry of components) {
      expect(
        entry.label,
        `${entry.component} ${entry.ref} has no name`
      ).toBeTruthy();
    }
    const pickers = components.filter(
      (entry) => entry.component === 'color-picker'
    );
    expect(pickers.map((entry) => entry.label)).toEqual([
      'Text color',
      'Background color',
    ]);

    const result = await agent.act({
      steps: [
        { ref: pickers[0]!.ref, action: 'setValue', args: ['#ef4444'] },
        { ref: pickers[1]!.ref, action: 'setValue', args: ['#fde047'] },
      ],
    });
    expect(result.ok, result.error?.message).toBe(true);
    expect(selectionStyle(editor, 'color')).toBe('#ef4444');
    expect(selectionStyle(editor, 'background-color')).toBe('#fde047');
    expect(editor.isEditable()).toBe(true);
  });
});
