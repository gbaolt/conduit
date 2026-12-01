import type { LexicalEditor, NodeKey } from 'lexical';
import { useEffect, useState } from 'react';

import type { CanvasHeading } from '../lib/canvas-heading-anchor';

function sameKeys(a: ReadonlySet<NodeKey>, b: ReadonlySet<NodeKey>) {
  return a.size === b.size && [...a].every((key) => b.has(key));
}

/** How far a heading must rise past the bottom of the canvas before its section counts as on screen. */
const HEADING_ENTER_MARGIN = 32;

/** Headings whose section, from the heading down to the next one shown, is on screen in the canvas. */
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
      // A heading inside a collapsed toggle has no box, so the section above it runs on to the next shown one.
      const shown = headings.flatMap((heading) => {
        const element = editor.getElementByKey(heading.key);
        return element && element.getClientRects().length > 0
          ? [{ key: heading.key, top: element.getBoundingClientRect().top }]
          : [];
      });

      const end = root.getBoundingClientRect().bottom;
      const next = new Set<NodeKey>();
      shown.forEach((heading, index) => {
        const bottom = shown[index + 1]?.top ?? end;
        if (
          heading.top < view.bottom - HEADING_ENTER_MARGIN &&
          bottom > view.top
        ) {
          next.add(heading.key);
        }
      });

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
