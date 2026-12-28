// @vitest-environment jsdom
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  COLLABORATION_TAG,
  createEditor,
} from 'lexical';
import { afterEach, expect, it } from 'vitest';

import { keepPausedCaret } from '../canvas-paused-caret';

afterEach(() => {
  document.body.replaceChildren();
});

it.each([
  ['a caret', 7, 7],
  ['a selection', 2, 7],
  ['a backward selection', 7, 2],
])('keeps %s when an edit arrives while paused', (_, anchor, focus) => {
  const root = document.createElement('div');
  root.contentEditable = 'true';
  document.body.append(root);
  const editor = createEditor({
    onError: (error) => {
      throw error;
    },
  });
  editor.setRootElement(root);
  keepPausedCaret(editor);
  const text = () => $getRoot().getAllTextNodes()[0]!;
  editor.update(
    () => {
      const row = $createParagraphNode().append(
        $createTextNode('before after')
      );
      $getRoot().append(row);
      text().select(anchor, focus);
    },
    { discrete: true }
  );
  editor.setEditable(false);

  editor.update(() => void text().setTextContent('before after, more'), {
    discrete: true,
    tag: COLLABORATION_TAG,
  });

  const shown = getSelection()!;
  expect(shown.anchorNode?.textContent).toBe('before after, more');
  expect([shown.anchorOffset, shown.focusOffset]).toEqual([anchor, focus]);
});
