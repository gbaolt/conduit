import {
  type Binding,
  syncCursorPositions,
  type SyncCursorPositionsFn,
} from '@lexical/yjs';

import { textOf } from './canvas-text-rows';

/** Whether the binding has every text node's letters as Yjs has them. If not, later edits land in the wrong place. */
function matchesYjs({ collabNodeMap }: Binding) {
  for (const node of collabNodeMap.values()) {
    if (!('_text' in node)) continue;
    let text = '';
    let next = node.getSharedType()._item?.right;
    for (; next; next = next.right) {
      if (next.deleted) continue;
      const letters = textOf(next);
      if (letters === null) break;
      text += letters;
    }
    if (text !== node._text) return false;
  }
  return true;
}

/**
 * What `CollaborationPlugin` runs after it commits a remote edit or an undo. When only a peer's cursor moves, the
 * plugin calls the library's own `syncCursorPositions` instead. An error thrown from here would get lost in
 * Lexical's commit, so every failure goes to `onError`.
 */
export function createCursorSync(
  onError: (error: unknown) => void
): SyncCursorPositionsFn {
  return (binding, provider, options) => {
    try {
      if ('collabNodeMap' in binding) {
        if (!matchesYjs(binding)) {
          throw new Error('The editor no longer matches the live canvas.');
        }
      }
      syncCursorPositions(binding, provider, options);
    } catch (error) {
      onError(error);
    }
  };
}
