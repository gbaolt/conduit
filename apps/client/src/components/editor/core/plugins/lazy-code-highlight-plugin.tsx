'use client';

import {
  $isCodeHighlightNode,
  $isCodeNode,
  type CodeNode,
} from '@lexical/code';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { mergeRegister } from '@lexical/utils';
import {
  $getNodeByKey,
  $nodesOfType,
  COLLABORATION_TAG,
  HISTORIC_TAG,
  HISTORY_MERGE_TAG,
  type NodeKey,
} from 'lexical';
import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';

import { CodeBlockNode } from '@/components/editor/core/nodes/code-block-node';

const CodeHighlightPlugin = dynamic(
  () =>
    import('./code-highlight-plugin').then(
      (module) => module.CodeHighlightPlugin
    ),
  { ssr: false }
);

/** Short settle so two writers opening an uncolored canvas at once hear each other's awareness first. */
const CLAIM_SETTLE_MS = 150;

function $isUncolored(node: CodeNode) {
  if (!node.getLanguage()) return false;
  if (!node.getTextContent().trim()) return false;
  return !node
    .getChildren()
    .some(
      (child) =>
        $isCodeHighlightNode(child) && child.getStyle().includes('--shiki')
    );
}

/** Mounts Shiki once the editor has a code block, so prose-only editors never download it. */
export function LazyCodeHighlightPlugin({
  localOnly = false,
  claimUncolored = false,
}: {
  localOnly?: boolean;
  /** True for at most one connected writer after sync so uncolored blocks already in the doc get colored once. */
  claimUncolored?: boolean;
} = {}) {
  const [editor] = useLexicalComposerContext();
  const [hasCodeBlocks, setHasCodeBlocks] = useState(false);
  const [localKeys] = useState(() => new Set<NodeKey>());
  const [remoteAfterOpen] = useState(() => new Set<NodeKey>());
  const claimedRef = useRef(false);
  const readyRef = useRef(false);

  useEffect(() => {
    if (claimUncolored) readyRef.current = true;
  }, [claimUncolored]);

  useEffect(() => {
    const cleanups: (() => void)[] = [];
    if (localOnly) {
      cleanups.push(
        editor.registerUpdateListener(
          ({
            dirtyElements,
            dirtyLeaves,
            editorState,
            prevEditorState,
            tags,
          }) => {
            if (tags.has(HISTORIC_TAG)) return;
            if (tags.has(COLLABORATION_TAG)) {
              if (!readyRef.current) return;
              editorState.read(() => {
                for (const key of dirtyElements.keys()) {
                  if (prevEditorState._nodeMap.has(key)) continue;
                  if ($isCodeNode($getNodeByKey(key))) {
                    remoteAfterOpen.add(key);
                  }
                }
              });
              return;
            }
            const isMerge = tags.has(HISTORY_MERGE_TAG);
            editorState.read(() => {
              for (const key of [...dirtyElements.keys(), ...dirtyLeaves]) {
                let node = $getNodeByKey(key);
                while (node) {
                  if ($isCodeNode(node)) {
                    const blockKey = node.getKey();
                    // A seed (such as an AI draft) creates a new CodeNode under HISTORY_MERGE_TAG.
                    if (!isMerge || !prevEditorState._nodeMap.has(blockKey)) {
                      localKeys.add(blockKey);
                    }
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
  }, [editor, hasCodeBlocks, localKeys, localOnly, remoteAfterOpen]);

  useEffect(() => {
    if (!localOnly || !claimUncolored || claimedRef.current) return;
    const timer = setTimeout(() => {
      claimedRef.current = true;
      editor.update(
        () => {
          for (const node of $nodesOfType(CodeBlockNode)) {
            if (remoteAfterOpen.has(node.getKey()) || !$isUncolored(node)) {
              continue;
            }
            localKeys.add(node.getKey());
            node.markDirty();
          }
        },
        { tag: HISTORY_MERGE_TAG }
      );
    }, CLAIM_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [claimUncolored, editor, localKeys, localOnly, remoteAfterOpen]);

  return (
    hasCodeBlocks && (
      <CodeHighlightPlugin localKeys={localOnly ? localKeys : undefined} />
    )
  );
}
