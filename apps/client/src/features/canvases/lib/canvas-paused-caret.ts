import { createDOMRange } from '@lexical/selection';
import {
  $getSelection,
  $isRangeSelection,
  COLLABORATION_TAG,
  getDOMSelection,
  type LexicalEditor,
} from 'lexical';

/**
 * Keeps the caret in place when someone else's edit arrives while the editor is paused. The browser moves the caret to
 * the start of a text that changes. Lexical puts it back only in an editable editor, and otherwise takes over that wrong
 * place, so the next letters would go there.
 */
export function keepPausedCaret(editor: LexicalEditor) {
  return editor.registerUpdateListener(({ editorState, tags }) => {
    if (editor.isEditable() || !tags.has(COLLABORATION_TAG)) return;
    const root = editor.getRootElement();
    const shown = getDOMSelection(root?.ownerDocument.defaultView ?? null);
    if (!root || !shown || !root.contains(shown.anchorNode)) return;
    editorState.read(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;
      const { anchor, focus } = selection;
      const range = createDOMRange(
        editor,
        anchor.getNode(),
        anchor.offset,
        focus.getNode(),
        focus.offset
      );
      if (!range) return;
      const start = [range.startContainer, range.startOffset] as const;
      const end = [range.endContainer, range.endOffset] as const;
      if (selection.isBackward()) shown.setBaseAndExtent(...end, ...start);
      else shown.setBaseAndExtent(...start, ...end);
    });
  });
}
