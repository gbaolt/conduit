// @vitest-environment jsdom
import type { CanvasDocument } from '@conduit/contract';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@/components/editor/plugins/lazy-code-highlight-plugin', () => ({
  LazyCodeHighlightPlugin: ({ localOnly }: { localOnly?: boolean }) => (
    <p>{localOnly ? 'local-highlighter' : 'highlighter'}</p>
  ),
}));
vi.mock('@/components/editor/plugins/code-block-plugin', () => ({
  CodeBlockPlugin: () => <p>code blocks</p>,
}));
vi.mock('@/components/editor/plugins/layout-plugin', () => ({
  LayoutPlugin: () => null,
}));
vi.mock('@/components/editor/plugins/callout-plugin', () => ({
  CalloutPlugin: () => null,
}));
vi.mock('@/components/editor/plugins/toggle-plugin', () => ({
  TogglePlugin: () => null,
}));
vi.mock('../canvas-editor-edit-plugins', () => ({
  CanvasEditorEditPlugins: () => <p>edit-plugins</p>,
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

it('highlights code locally and mounts edit plugins for someone who can edit', async () => {
  open(true);
  expect(screen.queryByText('local-highlighter')).not.toBeNull();
  expect(await screen.findByText('edit-plugins')).not.toBeNull();
});

it('highlights code locally for a viewer without mounting edit plugins', () => {
  open(false);
  expect(screen.queryByText('code blocks')).not.toBeNull();
  expect(screen.queryByText('local-highlighter')).not.toBeNull();
  expect(screen.queryByText('edit-plugins')).toBeNull();
});
