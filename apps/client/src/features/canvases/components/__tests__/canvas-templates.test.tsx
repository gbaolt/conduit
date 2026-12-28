// @vitest-environment jsdom
import type { CanvasDocument } from '@conduit/contract';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { act, cleanup, render, screen } from '@testing-library/react';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  type LexicalEditor,
} from 'lexical';
import { useEffect, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { CanvasTemplatePicker } from '../canvas-templates';

vi.mock('@/services/canvases/hooks', () => ({
  usePendingCanvasUpdates: () => () => [],
  useUpdateCanvas: () => ({ mutate: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

let editor: LexicalEditor;

/** Shows the edits it has seen, as the code block toolbar does. */
function Edits() {
  const [current] = useLexicalComposerContext();
  const [edits, setEdits] = useState(0);
  useEffect(() => {
    editor = current;
    return current.registerUpdateListener(() => setEdits((n) => n + 1));
  }, [current]);
  return <output>{edits}</output>;
}

function Canvas({ picker }: { picker: boolean }) {
  return (
    <LexicalComposer
      initialConfig={{
        namespace: 'test',
        onError: (error) => {
          throw error;
        },
      }}
    >
      <Edits />
      {picker && (
        <CanvasTemplatePicker canvas={{ id: 'c1' } as CanvasDocument} />
      )}
    </LexicalComposer>
  );
}

const type = () =>
  editor.update(() => {
    $getRoot().append($createParagraphNode().append($createTextNode('hello')));
  });

it('does not commit a waiting edit while it renders', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { rerender } = render(<Canvas picker={false} />);

  act(() => {
    type();
    rerender(<Canvas picker />);
  });

  expect(error).not.toHaveBeenCalled();
});

it('shows the templates only while the canvas is empty', async () => {
  render(<Canvas picker />);
  expect(screen.getByRole('group', { name: 'Templates' })).toBeTruthy();

  await act(async () => type());

  expect(screen.queryByRole('group', { name: 'Templates' })).toBeNull();
});
