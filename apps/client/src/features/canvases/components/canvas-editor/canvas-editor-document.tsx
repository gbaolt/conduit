'use client';

import type { CanvasDocument } from '@conduit/contract';
import { LexicalCollaboration } from '@lexical/react/LexicalCollaborationContext';
import { LexicalExtensionEditorComposer } from '@lexical/react/LexicalExtensionEditorComposer';
import type { LexicalEditor } from 'lexical';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useCanvasEditor } from '../../hooks/use-canvas-editor';
import {
  type CanvasEditorExportState,
  useCanvasEditorHandoff,
} from '../../hooks/use-canvas-editor-handoff';
import { keepPausedCaret } from '../../lib/canvas-paused-caret';
import { useCanvasCollab } from '../canvas-collab-provider';
import { CanvasCommentsPluginLive } from '../canvas-comments-plugin';
import { CanvasIssueEmbedRenderer } from '../canvas-issue-embed';
import { CanvasMessageEmbedRenderer } from '../canvas-message-embed';
import { CanvasEditorComments } from './canvas-editor-comments';
import { CanvasEditorHistory } from './canvas-editor-history';
import { CanvasEditorLive, type CanvasLiveState } from './canvas-editor-live';
import { CanvasEditorOutline } from './canvas-editor-outline';
import { CanvasEditorPlugins } from './canvas-editor-plugins';
import { CanvasEditorSharePrompt } from './canvas-editor-share-prompt';
import type { CanvasSaveStatus } from './canvas-editor-snapshot';
import { CanvasEditorSurface } from './canvas-editor-surface';

/** An editor that fails again this soon after a reopen would only fail in a loop. */
const REOPEN_AFTER_ERROR_MS = 30_000;

/** Returns false, without a reopen, when the last failure was too recent. */
function useReopenAfterError(reopen: () => void) {
  const failedAt = useRef(-Infinity);
  return useCallback(() => {
    const now = Date.now();
    if (now - failedAt.current < REOPEN_AFTER_ERROR_MS) return false;
    failedAt.current = now;
    reopen();
    return true;
  }, [reopen]);
}

export type CanvasEditorDocumentProps = {
  canvas: CanvasDocument;
  active: boolean;
  /** Skeleton shown while a history version is loading, or when no snapshot preview can be built. */
  fallback: ReactNode;
  namesAtMount: ReadonlyMap<string, string>;
  /** Where the avatars of everyone else on a live canvas render. */
  presenceSlot: HTMLElement | null;
  /** Where the outline of the canvas's headings renders. */
  tocSlot: HTMLElement | null;
  /** Where the narrow-screen outline trigger renders in the canvas chrome. */
  compactTocSlot: HTMLElement | null;
  /** Where the bar of blocks to insert renders, for editors. */
  insertBarSlot: HTMLElement | null;
  commentsOpen: boolean;
  onCommentsOpenChange: (open: boolean) => void;
  historyOpen: boolean;
  onHistoryOpenChange: (open: boolean) => void;
  savingVersion: boolean;
  onSavingVersionChange: (open: boolean) => void;
  onStatusChange: (status: CanvasSaveStatus) => void;
  onLiveLoadingChange: (loading: boolean) => void;
  /** The history version shown in place of the live document. Closing History drops it. */
  previewId: string | null;
  onPreviewIdChange: (versionId: string | null) => void;
  /** Hands the editor out, so the heading outside it can move the caret into the document. */
  onEditorChange?: (editor: LexicalEditor | null) => void;
  /** Hands out the editor currently on screen for Markdown export (live or version preview). */
  onExportChange?: (state: CanvasEditorExportState) => void;
};

export function CanvasEditorDocument({
  canvas,
  active,
  fallback,
  namesAtMount,
  presenceSlot,
  tocSlot,
  compactTocSlot,
  insertBarSlot,
  commentsOpen,
  onCommentsOpenChange,
  historyOpen,
  onHistoryOpenChange,
  savingVersion,
  onSavingVersionChange,
  onStatusChange,
  onLiveLoadingChange,
  previewId,
  onPreviewIdChange,
  onEditorChange,
  onExportChange,
}: CanvasEditorDocumentProps) {
  const collab = useCanvasCollab();
  const [initial] = useState(canvas);
  const [editor, rebuildEditor] = useCanvasEditor(initial, namesAtMount);
  const [anchor, setAnchor] = useState<HTMLDivElement | null>(null);
  const cursorsRef = useRef<HTMLDivElement | null>(null);
  const [liveState, setLiveState] = useState<CanvasLiveState>('loading');
  const [claimUncolored, setClaimUncolored] = useState(false);
  const [previewEditor, setPreviewEditor] = useState<LexicalEditor | null>(
    null
  );
  const handleLiveStateChange = useCallback(
    (next: CanvasLiveState) => {
      setLiveState(next);
      onLiveLoadingChange(next === 'loading');
    },
    [onLiveLoadingChange]
  );
  const loading = liveState === 'loading';
  const liveFailed = liveState === 'failed';
  const editable = canvas.access.edit && liveState === 'ready';

  // The opening's checkpoint serves only the first binding. A reopen reads the state it reopens for.
  const [reopened, setReopened] = useState(false);
  const checkpoint = useMemo(
    () => (reopened ? undefined : collab.checkpoint),
    [collab.checkpoint, reopened]
  );

  // A new editor remounts the live binding, which opens a fresh doc from the server.
  const reopen = useCallback(() => {
    setReopened(true);
    setLiveState('loading');
    onLiveLoadingChange(true);
    rebuildEditor();
  }, [rebuildEditor, onLiveLoadingChange]);
  const reopenAfterError = useReopenAfterError(reopen);

  const preview = (versionId: string | null) => {
    onPreviewIdChange(versionId);
    // Leaving a preview hands the keyboard back to the document.
    if (!versionId) requestAnimationFrame(() => editor.focus());
  };

  useEffect(() => {
    editor.setEditable(editable);
  }, [editor, editable]);
  useEffect(() => keepPausedCaret(editor), [editor]);

  useCanvasEditorHandoff({
    editor,
    loading,
    previewId,
    previewEditor,
    onEditorChange,
    onExportChange,
  });

  return (
    <LexicalCollaboration>
      <CanvasMessageEmbedRenderer canvasId={canvas.id}>
        <CanvasIssueEmbedRenderer>
          <LexicalExtensionEditorComposer
            key={editor.getKey()}
            initialEditor={editor}
          >
            <CanvasCommentsPluginLive
              canvasId={canvas.id}
              canComment={canvas.access.comment && editable}
              panelOpen={commentsOpen}
              onPanelOpenChange={onCommentsOpenChange}
            >
              <CanvasEditorLive
                canvas={canvas}
                checkpoint={checkpoint}
                names={namesAtMount}
                onReopen={reopen}
                onEditorError={reopenAfterError}
                cursorsRef={cursorsRef}
                presenceSlot={presenceSlot}
                onStateChange={handleLiveStateChange}
                onStatusChange={onStatusChange}
                onClaimUncoloredChange={setClaimUncolored}
              />
              {editable && !canvas.roomId && canvas.access.manageSharing && (
                <CanvasEditorSharePrompt canvasId={canvas.id} />
              )}
              <CanvasEditorPlugins
                canvas={canvas}
                anchor={anchor}
                insertBarSlot={!loading && !previewId ? insertBarSlot : null}
                claimUncolored={claimUncolored}
              />
              <CanvasEditorOutline
                active={active}
                loading={loading}
                previewing={previewId !== null}
                tocSlot={tocSlot}
                compactTocSlot={compactTocSlot}
              />
              <CanvasEditorHistory
                canvas={canvas}
                editable={editable}
                fallback={fallback}
                open={historyOpen}
                onOpenChange={onHistoryOpenChange}
                previewId={previewId}
                onPreview={preview}
                onPreviewEditorChange={setPreviewEditor}
                savingVersion={savingVersion}
                onSavingVersionChange={onSavingVersionChange}
              />
              <CanvasEditorSurface
                ref={(element) => {
                  cursorsRef.current = element;
                  setAnchor(element);
                }}
                canvas={canvas}
                names={namesAtMount}
                editable={editable}
                hidden={loading || liveFailed || previewId !== null}
              />
              <CanvasEditorComments panelOpen={commentsOpen} />
            </CanvasCommentsPluginLive>
          </LexicalExtensionEditorComposer>
        </CanvasIssueEmbedRenderer>
      </CanvasMessageEmbedRenderer>
    </LexicalCollaboration>
  );
}
