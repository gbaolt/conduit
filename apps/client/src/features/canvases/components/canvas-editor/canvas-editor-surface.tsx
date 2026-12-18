'use client';

import type { CanvasDocument } from '@conduit/contract';
import { MarkdownDocument } from '@conduit/ui/components/markdown-editor';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import type { LexicalEditor } from 'lexical';
import { type Ref, useEffect, useState } from 'react';

import {
  $appendCanvasMarkdown,
  canvasMarkdownOf,
} from '../../lib/canvas-extension';
import { CanvasTemplatePicker } from '../canvas-templates';

/** Converting a long canvas to Markdown on every keystroke would slow typing, so the copy waits for a pause. */
const MARKDOWN_DELAY_MS = 300;

/** The document as Markdown, which an agent reads as the canvas's value. */
function useCanvasMarkdown(editor: LexicalEditor) {
  const [markdown, setMarkdown] = useState(() => canvasMarkdownOf(editor));

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unregister = editor.registerUpdateListener(
      ({ dirtyElements, dirtyLeaves }) => {
        if (dirtyElements.size === 0 && dirtyLeaves.size === 0) return;
        clearTimeout(timer);
        timer = setTimeout(
          () => setMarkdown(canvasMarkdownOf(editor)),
          MARKDOWN_DELAY_MS
        );
      }
    );
    return () => {
      clearTimeout(timer);
      unregister();
    };
  }, [editor]);

  return [markdown, setMarkdown] as const;
}

/**
 * The live document's editable area, with the template picker under an empty canvas. An agent sees it as a
 * Markdown document named after the canvas, and may only add to its end, since other people edit it too.
 */
export function CanvasEditorSurface({
  canvas,
  names,
  editable,
  hidden,
  ref,
}: {
  canvas: CanvasDocument;
  names: ReadonlyMap<string, string>;
  editable: boolean;
  hidden: boolean;
  ref: Ref<HTMLDivElement>;
}) {
  const [editor] = useLexicalComposerContext();
  const [markdown, setMarkdown] = useCanvasMarkdown(editor);

  const append = (more: string) => {
    editor.update(() => $appendCanvasMarkdown(more, names));
    setMarkdown(canvasMarkdownOf(editor));
  };

  return (
    <MarkdownDocument
      ref={ref}
      hidden={hidden}
      aria-label={canvas.title}
      value={markdown}
      readOnly={!editable}
      onAppend={append}
      className="relative"
    >
      <ContentEditable
        aria-label={canvas.title}
        aria-placeholder="Type / for blocks"
        aria-readonly={!editable}
        placeholder={
          <div className="text-muted-foreground pointer-events-none absolute top-0 left-8 leading-7 select-none">
            Type / for blocks, @ to mention someone
          </div>
        }
        className="min-h-[50dvh] pb-24 pl-8 leading-7 outline-none"
      />
      {editable && <CanvasTemplatePicker canvas={canvas} />}
    </MarkdownDocument>
  );
}
