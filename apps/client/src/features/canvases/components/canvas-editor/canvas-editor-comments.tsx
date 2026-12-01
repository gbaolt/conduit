'use client';

import dynamic from 'next/dynamic';

import { useOpenedOnce } from '../../hooks/use-opened-once';
import { useCanvasComments } from '../canvas-comments-plugin';

// Each loads the first time it is needed, so opening a canvas carries only the document.
const CanvasCommentPopover = dynamic(
  () =>
    import('../canvas-comment-popover').then(
      (module) => module.CanvasCommentPopover
    ),
  { ssr: false }
);
const CanvasCommentsPanel = dynamic(
  () =>
    import('../canvas-comments-panel').then(
      (module) => module.CanvasCommentsPanel
    ),
  { ssr: false }
);

/** The popover for a comment being written, and the comments panel once it first opens. */
export function CanvasEditorComments({ panelOpen }: { panelOpen: boolean }) {
  const { draft } = useCanvasComments();
  const panelOpened = useOpenedOnce(panelOpen);

  return (
    <>
      {draft && <CanvasCommentPopover />}
      {panelOpened && <CanvasCommentsPanel />}
    </>
  );
}
