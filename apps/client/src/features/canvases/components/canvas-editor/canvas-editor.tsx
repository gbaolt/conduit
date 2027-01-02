'use client';

import type { CanvasDocument } from '@conduit/contract';
import { useState } from 'react';

import { useWorkspaceMembers } from '@/services/workspaces/hooks';

import {
  CanvasCollabProvider,
  type CanvasYjsOpening,
} from '../canvas-collab-provider';
import {
  CanvasEditorDocument,
  type CanvasEditorDocumentProps,
} from './canvas-editor-document';
import { CanvasSnapshotPreview } from './canvas-snapshot-preview';

/**
 * The canvas document, with a floating toolbar on selection, a `/` block menu, and a drag handle per block.
 * There is no fixed toolbar. Loaded on demand, so a channel's first load does not carry the editor.
 */
export function CanvasEditor({
  canvas,
  opening,
  active = true,
  fallback,
  presenceSlot,
  tocSlot,
  compactTocSlot,
  ...props
}: Omit<
  CanvasEditorDocumentProps,
  | 'namesAtMount'
  | 'active'
  | 'onLiveLoadingChange'
  | 'previewId'
  | 'onPreviewIdChange'
> & {
  /** Read once, when the editor mounts. Remount with a `key` to open another canvas. */
  canvas: CanvasDocument;
  opening: CanvasYjsOpening;
  active?: boolean;
}) {
  const { data: workspaceMembers } = useWorkspaceMembers();
  // Names only label mentions in Markdown without a saved state, so a later members refresh must not rebuild.
  const [namesAtMount] = useState<ReadonlyMap<string, string>>(
    () => new Map(workspaceMembers?.map((m) => [m.userId, m.name]))
  );
  const [liveLoading, setLiveLoading] = useState(true);
  const [previewId, setPreviewId] = useState<string | null>(null);
  if (!props.historyOpen && previewId) setPreviewId(null);
  const showSnapshotPreview =
    !opening.isError && liveLoading && previewId === null;

  return (
    <>
      {showSnapshotPreview && (
        <CanvasSnapshotPreview
          canvas={canvas}
          names={namesAtMount}
          fallback={fallback}
          tocSlot={tocSlot}
          compactTocSlot={compactTocSlot}
        />
      )}
      <CanvasCollabProvider opening={opening} fallback={null}>
        <CanvasEditorDocument
          // A live binding opened to read never sends edits, so a change of access opens a new one.
          key={String(canvas.access.edit)}
          canvas={canvas}
          active={active}
          fallback={fallback}
          namesAtMount={namesAtMount}
          presenceSlot={presenceSlot}
          tocSlot={tocSlot}
          compactTocSlot={compactTocSlot}
          onLiveLoadingChange={setLiveLoading}
          previewId={previewId}
          onPreviewIdChange={setPreviewId}
          {...props}
        />
      </CanvasCollabProvider>
    </>
  );
}
