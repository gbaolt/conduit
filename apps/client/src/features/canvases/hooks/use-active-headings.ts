import type { LexicalEditor, NodeKey } from 'lexical';
import { useEffect, useState } from 'react';

import type { CanvasHeading } from '../lib/canvas-heading-anchor';

function sameKeys(a: ReadonlySet<NodeKey>, b: ReadonlySet<NodeKey>) {
  return a.size === b.size && [...a].every((key) => b.has(key));
}

/** How far a heading must rise past the bottom of the canvas before it counts as on screen. */
const HEADING_ENTER_MARGIN = 64;

/** Headings shown in the canvas: at least half of each above the bottom margin and below the top edge. */
export function useActiveHeadings(
  editor: LexicalEditor,
  headings: CanvasHeading[]
) {
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const [activeKeys, setActiveKeys] = useState<ReadonlySet<NodeKey>>(
    () => new Set()
  );

  useEffect(() => editor.registerRootListener(setRoot), [editor]);

  useEffect(() => {
    const scroller = root?.closest('[data-slot="canvas-layout"]');
    if (!root || !scroller || headings.length === 0) return;

    let frame = 0;
    const update = () => {
      frame = 0;
      const view = scroller.getBoundingClientRect();
      const next = new Set<NodeKey>();
      for (const heading of headings) {
        // A heading inside a collapsed toggle has no box.
        const rect = editor
          .getElementByKey(heading.key)
          ?.getBoundingClientRect();
        if (!rect || rect.height === 0) continue;
        const middle = (rect.top + rect.bottom) / 2;
        if (middle > view.top && middle < view.bottom - HEADING_ENTER_MARGIN) {
          next.add(heading.key);
        }
      }

      setActiveKeys((current) => (sameKeys(current, next) ? current : next));
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();

    scroller.addEventListener('scroll', schedule, { passive: true });
    // Opening a toggle or resizing the window moves sections without a scroll or a heading edit.
    const resize = new ResizeObserver(schedule);
    resize.observe(root);
    resize.observe(scroller);
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener('scroll', schedule);
      resize.disconnect();
    };
  }, [editor, root, headings]);

  return activeKeys;
}
