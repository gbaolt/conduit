'use client';

import { $isCodeNode } from '@lexical/code';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { mergeRegister } from '@lexical/utils';
import {
  $getNodeByKey,
  COLLABORATION_TAG,
  HISTORIC_TAG,
  HISTORY_MERGE_TAG,
  type NodeKey,
} from 'lexical';
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';

import { CodeBlockNode } from '@/components/editor/nodes/code-block-node';

const CodeHighlightPlugin = dynamic(
  () =>
    import('./code-highlight-plugin').then(
      (module) => module.CodeHighlightPlugin
    ),
  { ssr: false }
);

/** Mounts Shiki once the editor has a code block, so prose-only editors never download it. */
export function LazyCodeHighlightPlugin({
  localOnly = false,
}: {
  localOnly?: boolean;
} = {}) {
  const [editor] = useLexicalComposerContext();
  const [hasCodeBlocks, setHasCodeBlocks] = useState(false);
  const [localKeys] = useState(() => new Set<NodeKey>());

  useEffect(() => {
    const cleanups: (() => void)[] = [];
    if (localOnly) {
      cleanups.push(
        editor.registerUpdateListener(
          ({ dirtyElements, dirtyLeaves, editorState, tags }) => {
            if (
              tags.has(COLLABORATION_TAG) ||
              tags.has(HISTORIC_TAG) ||
              tags.has(HISTORY_MERGE_TAG)
            ) {
              return;
            }
            editorState.read(() => {
              for (const key of [...dirtyElements.keys(), ...dirtyLeaves]) {
                let node = $getNodeByKey(key);
                while (node) {
                  if ($isCodeNode(node)) {
                    localKeys.add(node.getKey());
                    break;
                  }
                  node = node.getParent();
                }
              }
            });
          }
        )
      );
    }
    if (!hasCodeBlocks) {
      cleanups.push(
        editor.registerMutationListener(
          CodeBlockNode,
          (mutations) => {
            for (const mutation of mutations.values()) {
              if (mutation !== 'destroyed') {
                setHasCodeBlocks(true);
                return;
              }
            }
          },
          { skipInitialization: false }
        )
      );
    }
    return mergeRegister(...cleanups);
  }, [editor, hasCodeBlocks, localKeys, localOnly]);

  return (
    hasCodeBlocks && (
      <CodeHighlightPlugin localKeys={localOnly ? localKeys : undefined} />
    )
  );
}
