'use client';

import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';

import { useCanvasHeadings } from '../../hooks/use-canvas-headings';
import { CanvasToc, CanvasTocHashScroll } from '../canvas-toc';

/** One heading subscription for both the hash scroll and the outline. */
export function CanvasEditorOutline({
  active,
  loading,
  previewing,
  tocSlot,
  compactTocSlot,
}: {
  active: boolean;
  loading: boolean;
  previewing: boolean;
  tocSlot: HTMLElement | null;
  compactTocSlot: HTMLElement | null;
}) {
  const [editor] = useLexicalComposerContext();
  const headings = useCanvasHeadings(editor);

  return (
    <>
      <CanvasTocHashScroll
        headings={headings}
        ready={!loading}
        visible={active && !loading && !previewing}
      />
      {!loading && !previewing && (
        <CanvasToc
          headings={headings}
          slot={tocSlot}
          compactSlot={compactTocSlot}
          side="left"
        />
      )}
    </>
  );
}
