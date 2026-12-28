// @vitest-environment jsdom
import type { CanvasDocument } from '@conduit/contract';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@/components/editor/core/plugins/lazy-code-highlight-plugin', () => ({
  LazyCodeHighlightPlugin: () => <p>highlighter</p>,
}));
vi.mock('@/components/editor/core/plugins/code-block-plugin', () => ({
  CodeBlockPlugin: () => <p>code blocks</p>,
}));
vi.mock('@/components/editor/blocks/plugins/layout-plugin', () => ({
  LayoutPlugin: () => null,
}));
vi.mock('@/components/editor/blocks/plugins/callout-plugin', () => ({
  CalloutPlugin: () => null,
}));
vi.mock('@/components/editor/blocks/plugins/toggle-plugin', () => ({
  TogglePlugin: () => null,
}));
vi.mock('../canvas-editor-edit-plugins', () => ({
  CanvasEditorEditPlugins: () => null,
}));

import { CanvasEditorPlugins } from '../canvas-editor-plugins';

afterEach(cleanup);

const open = (edit: boolean) =>
  render(
    <LexicalComposer
      initialConfig={{
        namespace: 'test',
        onError: (error) => {
          throw error;
        },
      }}
    >
      <CanvasEditorPlugins
        canvas={{ id: 'c1', access: { edit } } as CanvasDocument}
        anchor={null}
        insertBarSlot={null}
      />
    </LexicalComposer>
  );

it('highlights code for someone who can edit', () => {
  open(true);
  expect(screen.queryByText('highlighter')).not.toBeNull();
});

it('leaves the document of a viewer as the writers stored it', () => {
  open(false);
  expect(screen.queryByText('code blocks')).not.toBeNull();
  expect(screen.queryByText('highlighter')).toBeNull();
});
