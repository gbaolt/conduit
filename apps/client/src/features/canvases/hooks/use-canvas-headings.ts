import { $isHeadingNode, type HeadingNode } from '@lexical/rich-text';
import type { ElementNode, LexicalEditor } from 'lexical';
import { $getRoot, $isElementNode } from 'lexical';
import { useEffect, useState } from 'react';

import type { CanvasHeading } from '../lib/canvas-heading-anchor';
import {
  $getHeadingAnchorId,
  assignHeadingAnchors,
  sameHeadings,
} from '../lib/canvas-heading-anchor';

function $collectHeadings(node: ElementNode, out: HeadingNode[]) {
  for (const child of node.getChildren()) {
    if ($isHeadingNode(child)) {
      out.push(child);
    } else if ($isElementNode(child)) {
      $collectHeadings(child, out);
    }
  }
}

export function $readHeadings(): CanvasHeading[] {
  const nodes: HeadingNode[] = [];
  $collectHeadings($getRoot(), nodes);

  return assignHeadingAnchors(
    nodes.map((node) => ({
      key: node.getKey(),
      text: node.getTextContent(),
      anchorId: $getHeadingAnchorId(node),
      depth: Math.min(Number(node.getTag().slice(1)), 3),
    }))
  );
}

export function useCanvasHeadings(editor: LexicalEditor) {
  const [headings, setHeadings] = useState(() => editor.read($readHeadings));

  useEffect(
    () =>
      editor.registerUpdateListener(
        ({ editorState, dirtyElements, dirtyLeaves }) => {
          if (dirtyElements.size === 0 && dirtyLeaves.size === 0) return;
          const next = editorState.read($readHeadings);
          // Most edits leave the outline as it was, so they must not re-render it.
          setHeadings((current) =>
            sameHeadings(current, next) ? current : next
          );
        }
      ),
    [editor]
  );

  return headings;
}
