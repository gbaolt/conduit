import {
  $generateNodesFromMarkdownString,
  type Transformer,
} from '@lexical/markdown';
import { $getRoot, $isParagraphNode } from 'lexical';

/**
 * Adds Markdown after the last block, leaving the selection where it is. An empty document's one blank
 * line is replaced, so the text does not start under an empty line. Call inside `editor.update()`.
 */
export function $appendMarkdown(markdown: string, transformers: Transformer[]) {
  const root = $getRoot();
  const only = root.getChildrenSize() === 1 ? root.getFirstChild() : null;
  const nodes = $generateNodesFromMarkdownString(markdown, transformers);
  if ($isParagraphNode(only) && only.isEmpty()) only.remove();
  root.append(...nodes);
}
