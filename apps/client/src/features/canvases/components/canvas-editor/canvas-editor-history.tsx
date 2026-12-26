'use client';

import type { CanvasDocument } from '@conduit/contract';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import type { LexicalEditor } from 'lexical';
import dynamic from 'next/dynamic';
import type { ReactNode } from 'react';

import { useOpenedOnce } from '../../hooks/use-opened-once';
import { CanvasHistoryPanelSync } from '../canvas-history-panel-sync';
import { CanvasViewEditorSkeleton } from '../canvas-view-skeleton';

// Each loads the first time it is needed, so opening a canvas carries only the document.
const CanvasHistoryPanel = dynamic(
  () =>
    import('../canvas-history-panel').then(
      (module) => module.CanvasHistoryPanel
    ),
  { ssr: false }
);
const CanvasHistoryPreview = dynamic(
  () =>
    import('../canvas-history-preview').then(
      (module) => module.CanvasHistoryPreview
    ),
  { ssr: false, loading: () => <CanvasViewEditorSkeleton /> }
);
const CanvasSaveVersionDialog = dynamic(
  () =>
    import('../canvas-save-version-dialog').then(
      (module) => module.CanvasSaveVersionDialog
    ),
  { ssr: false }
);

/** The History panel, the version it previews in place of the live document, and the save-version dialog. */
export function CanvasEditorHistory({
  canvas,
  editable,
  fallback,
  open,
  onOpenChange,
  previewId,
  onPreview,
  onPreviewEditorChange,
  savingVersion,
  onSavingVersionChange,
}: {
  canvas: CanvasDocument;
  /** False while the editor may lack other people's edits, which no version should be made from. */
  editable: boolean;
  fallback: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  previewId: string | null;
  onPreview: (versionId: string | null) => void;
  onPreviewEditorChange: (editor: LexicalEditor | null) => void;
  savingVersion: boolean;
  onSavingVersionChange: (open: boolean) => void;
}) {
  const [editor] = useLexicalComposerContext();
  const opened = useOpenedOnce(open);
  const saveVersionOpened = useOpenedOnce(savingVersion);

  return (
    <>
      {previewId && (
        <CanvasHistoryPreview
          canvasId={canvas.id}
          versionId={previewId}
          editor={editor}
          canRestore={editable}
          fallback={fallback}
          onExit={() => onPreview(null)}
          onRestored={() => onPreview(null)}
          onPreviewEditorChange={onPreviewEditorChange}
        />
      )}
      {opened && (
        <CanvasHistoryPanel
          canvasId={canvas.id}
          canEdit={canvas.access.edit}
          open={open}
          onOpenChange={onOpenChange}
          previewId={previewId}
          onPreview={onPreview}
          onSaveVersion={() => onSavingVersionChange(true)}
        />
      )}
      <CanvasHistoryPanelSync canvasId={canvas.id} />
      {canvas.access.edit && saveVersionOpened && (
        <CanvasSaveVersionDialog
          canvasId={canvas.id}
          canSave={editable}
          open={savingVersion}
          onOpenChange={onSavingVersionChange}
        />
      )}
    </>
  );
}
