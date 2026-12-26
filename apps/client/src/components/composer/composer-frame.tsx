'use client';

import { MarkdownEditor } from '@conduit/ui/components/markdown-editor';
import { $convertFromMarkdownString } from '@lexical/markdown';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { $createParagraphNode, $getRoot } from 'lexical';
import { type ReactNode, type Ref, use } from 'react';

import { $appendMarkdown } from '@/components/editor/core/utils/append-markdown';
import { MentionNames } from '@/features/messages/context/mention-names';
import { composerTransformers } from '@/features/messages/lib/composer-extension';

/** The composer's frame. An agent sees it as a Markdown editor named `label`, whose value is the draft. */
export function ComposerFrame({
  label,
  markdown,
  ref,
  children,
}: {
  label: string;
  markdown: string;
  ref: Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  const [editor] = useLexicalComposerContext();
  const names = use(MentionNames);

  const replace = (next: string) =>
    editor.update(() => {
      const root = $getRoot();
      $convertFromMarkdownString(next, composerTransformers(names));
      if (root.isEmpty()) root.append($createParagraphNode());
    });

  const append = (more: string) =>
    editor.update(() => $appendMarkdown(more, composerTransformers(names)));

  return (
    <MarkdownEditor
      ref={ref}
      aria-label={label}
      value={markdown}
      onValueChange={replace}
      onAppend={append}
      className="outline-shadow bg-background dark:bg-pane relative flex flex-col rounded-xl border"
    >
      {children}
    </MarkdownEditor>
  );
}
