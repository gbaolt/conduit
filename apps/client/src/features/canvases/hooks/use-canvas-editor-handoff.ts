import type { LexicalEditor } from 'lexical';
import { useEffect } from 'react';

export type CanvasEditorExportState = {
  editor: LexicalEditor | null;
  disabled: boolean;
};

/**
 * Hands the editors to the canvas chrome outside the composer: the live editor once it loads, for the heading,
 * and the one on screen, live or a history version, for Markdown export. Both go back to null on unmount.
 */
export function useCanvasEditorHandoff({
  editor,
  loading,
  previewId,
  previewEditor,
  onEditorChange,
  onExportChange,
}: {
  editor: LexicalEditor;
  loading: boolean;
  previewId: string | null;
  previewEditor: LexicalEditor | null;
  onEditorChange?: (editor: LexicalEditor | null) => void;
  onExportChange?: (state: CanvasEditorExportState) => void;
}) {
  useEffect(() => {
    onEditorChange?.(loading ? null : editor);
    return () => onEditorChange?.(null);
  }, [editor, loading, onEditorChange]);

  useEffect(() => {
    let activeEditor: LexicalEditor | null = null;
    if (previewId) {
      activeEditor = previewEditor;
    } else if (!loading) {
      activeEditor = editor;
    }
    onExportChange?.({
      editor: activeEditor,
      disabled: Boolean(previewId) && !previewEditor,
    });
  }, [editor, loading, previewId, previewEditor, onExportChange]);

  useEffect(
    () => () => onExportChange?.({ editor: null, disabled: false }),
    [onExportChange]
  );
}
