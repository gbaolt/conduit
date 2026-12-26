'use client';

import type { CanvasDocument } from '@conduit/contract';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { $insertNodeToNearestRoot } from '@lexical/utils';
import {
  $getRoot,
  $getSelection,
  COMMAND_PRIORITY_HIGH,
  PASTE_COMMAND,
} from 'lexical';
import dynamic from 'next/dynamic';
import { useEffect } from 'react';

import { $createMessageEmbedNode } from '@/components/editor/blocks/nodes/message-embed-node';
import { CalloutPlugin } from '@/components/editor/blocks/plugins/callout-plugin';
import { LayoutPlugin } from '@/components/editor/blocks/plugins/layout-plugin';
import { TogglePlugin } from '@/components/editor/blocks/plugins/toggle-plugin';
import { CodeBlockPlugin } from '@/components/editor/core/plugins/code-block-plugin';
import { LazyCodeHighlightPlugin } from '@/components/editor/core/plugins/lazy-code-highlight-plugin';

import { parseMessageUrl } from '../../lib/message-url';

// Loads the first time someone who can edit opens a canvas, so readers never carry it.
const CanvasEditorEditPlugins = dynamic(
  () =>
    import('./canvas-editor-edit-plugins').then(
      (module) => module.CanvasEditorEditPlugins
    ),
  { ssr: false }
);

/** Pasting a Conduit message link on its own embeds the message instead of the link. */
function CanvasEditorMessagePaste() {
  const [editor] = useLexicalComposerContext();

  useEffect(
    () =>
      editor.registerCommand(
        PASTE_COMMAND,
        (event) => {
          const text =
            event instanceof ClipboardEvent
              ? event.clipboardData?.getData('text/plain')
              : null;
          const messageId =
            text && parseMessageUrl(text, window.location.origin);
          if (!messageId) return false;
          event.preventDefault();
          if (!$getSelection()) $getRoot().selectEnd();
          $insertNodeToNearestRoot($createMessageEmbedNode(messageId));
          return true;
        },
        COMMAND_PRIORITY_HIGH
      ),
    [editor]
  );

  return null;
}

export function CanvasEditorPlugins({
  canvas,
  anchor,
  insertBarSlot,
  claimUncolored = false,
}: {
  canvas: CanvasDocument;
  anchor: HTMLDivElement | null;
  insertBarSlot: HTMLElement | null;
  claimUncolored?: boolean;
}) {
  return (
    <>
      <CodeBlockPlugin />
      <LayoutPlugin />
      <CalloutPlugin />
      <TogglePlugin />
      {canvas.access.edit && (
        <>
          {/* It writes the colors into the document. A viewer reads the ones writers stored, and cannot send its own. */}
          <LazyCodeHighlightPlugin localOnly claimUncolored={claimUncolored} />
          <CanvasEditorMessagePaste />
          <CanvasEditorEditPlugins
            canvas={canvas}
            anchor={anchor}
            insertBarSlot={insertBarSlot}
          />
        </>
      )}
    </>
  );
}
