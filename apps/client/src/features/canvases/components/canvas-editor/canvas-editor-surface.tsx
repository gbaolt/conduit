'use client';

import type { CanvasDocument } from '@conduit/contract';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import type { Ref } from 'react';

import { CanvasTemplatePicker } from '../canvas-templates';

/** The live document's editable area, with the template picker under an empty canvas. */
export function CanvasEditorSurface({
  canvas,
  editable,
  hidden,
  ref,
}: {
  canvas: CanvasDocument;
  editable: boolean;
  hidden: boolean;
  ref: Ref<HTMLDivElement>;
}) {
  return (
    <div ref={ref} hidden={hidden} className="relative">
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
    </div>
  );
}
