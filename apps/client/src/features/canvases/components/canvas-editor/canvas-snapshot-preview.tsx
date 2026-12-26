'use client';

import type { CanvasDocument } from '@conduit/contract';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { LexicalExtensionEditorComposer } from '@lexical/react/LexicalExtensionEditorComposer';
import type { LexicalEditorWithDispose } from 'lexical';
import { Component, type ReactNode, useEffect, useMemo, useState } from 'react';

import { CalloutPlugin } from '@/components/editor/blocks/plugins/callout-plugin';
import { LayoutPlugin } from '@/components/editor/blocks/plugins/layout-plugin';
import { TogglePlugin } from '@/components/editor/blocks/plugins/toggle-plugin';
import { CodeBlockPlugin } from '@/components/editor/core/plugins/code-block-plugin';
import { LazyCodeHighlightPlugin } from '@/components/editor/core/plugins/lazy-code-highlight-plugin';

import { useCanvasHeadings } from '../../hooks/use-canvas-headings';
import { tryBuildCanvasPreviewEditor } from '../../lib/canvas-snapshot-preview';
import { disposedEditors } from '../../lib/disposed-editors';
import { CanvasIssueEmbedRenderer } from '../canvas-issue-embed';
import { CanvasMessageEmbedRenderer } from '../canvas-message-embed';
import { CanvasToc } from '../canvas-toc';

function CanvasSnapshotPreviewToc({
  tocSlot,
  compactTocSlot,
}: {
  tocSlot: HTMLElement | null;
  compactTocSlot: HTMLElement | null;
}) {
  const [editor] = useLexicalComposerContext();
  const headings = useCanvasHeadings(editor);

  return (
    <CanvasToc
      headings={headings}
      slot={tocSlot}
      compactSlot={compactTocSlot}
      side="left"
    />
  );
}

class CanvasSnapshotPreviewBoundary extends Component<
  { fallback: ReactNode; onError: () => void; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onError();
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function CanvasSnapshotPreviewEditor({
  canvasId,
  title,
  content,
  names,
  fallback,
  tocSlot,
  compactTocSlot,
}: {
  canvasId: string;
  title: string;
  content: Pick<CanvasDocument, 'snapshotJson' | 'markdown'>;
  names: ReadonlyMap<string, string>;
  fallback: ReactNode;
  tocSlot: HTMLElement | null;
  compactTocSlot: HTMLElement | null;
}) {
  const [editor, setEditor] = useState<LexicalEditorWithDispose | null>(() =>
    tryBuildCanvasPreviewEditor(content, names)
  );

  useEffect(() => {
    if (!editor) return;
    if (disposedEditors.has(editor)) {
      setEditor(tryBuildCanvasPreviewEditor(content, names));
      return;
    }
    return () => {
      editor.dispose();
      disposedEditors.add(editor);
    };
  }, [editor, content, names]);

  if (editor === null) return fallback;

  return (
    <CanvasMessageEmbedRenderer canvasId={canvasId}>
      <CanvasIssueEmbedRenderer>
        <LexicalExtensionEditorComposer
          key={editor.getKey()}
          initialEditor={editor}
        >
          <ContentEditable
            aria-label={title}
            aria-readonly
            className="min-h-[50dvh] pb-24 pl-8 leading-7 outline-none"
          />
          <CanvasSnapshotPreviewToc
            tocSlot={tocSlot}
            compactTocSlot={compactTocSlot}
          />
          <LazyCodeHighlightPlugin />
          <CodeBlockPlugin />
          <LayoutPlugin />
          <CalloutPlugin />
          <TogglePlugin />
        </LexicalExtensionEditorComposer>
      </CanvasIssueEmbedRenderer>
    </CanvasMessageEmbedRenderer>
  );
}

/** Read-only Postgres snapshot rendered while the live document opens and first syncs. */
export function CanvasSnapshotPreview({
  canvas,
  names,
  fallback,
  tocSlot,
  compactTocSlot,
}: {
  canvas: CanvasDocument;
  names: ReadonlyMap<string, string>;
  fallback: ReactNode;
  tocSlot: HTMLElement | null;
  compactTocSlot: HTMLElement | null;
}) {
  const [initial] = useState(canvas);
  const [mode, setMode] = useState<'snapshot' | 'markdown' | 'fallback'>(() => {
    if (initial.snapshotJson !== null) return 'snapshot';
    return initial.markdown.length > 0 ? 'markdown' : 'fallback';
  });
  const markdownContent = useMemo(
    () => ({ snapshotJson: null, markdown: initial.markdown }),
    [initial.markdown]
  );

  if (mode === 'fallback') return fallback;

  const content = mode === 'snapshot' ? initial : markdownContent;
  const handleError = () =>
    setMode((current) =>
      current === 'snapshot' && initial.markdown.length > 0
        ? 'markdown'
        : 'fallback'
    );

  return (
    <CanvasSnapshotPreviewBoundary
      key={mode}
      fallback={fallback}
      onError={handleError}
    >
      <CanvasSnapshotPreviewEditor
        key={mode}
        canvasId={canvas.id}
        title={canvas.title}
        content={content}
        names={names}
        fallback={fallback}
        tocSlot={tocSlot}
        compactTocSlot={compactTocSlot}
      />
    </CanvasSnapshotPreviewBoundary>
  );
}
