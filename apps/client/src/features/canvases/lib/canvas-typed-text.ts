import type { Binding } from '@lexical/yjs';
import { $getSelection, $isRangeSelection } from 'lexical';
import type { Doc, Transaction } from 'yjs';

type CollabNode =
  Binding['collabNodeMap'] extends Map<unknown, infer Node> ? Node : never;
type CollabTextNode = Extract<CollabNode, { _text: string }>;

/**
 * Where the caret says that text was typed, when that is not where Lexical puts it. Typed in front of the same letter,
 * a letter could be the first or the second of the two. Lexical only compares the texts and takes the second.
 */
function $findTyped(
  { _key: key, _text: old }: CollabTextNode,
  index: number,
  typed: string
) {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return null;
  if (selection.anchor.key !== key) return null;
  const start = selection.anchor.offset - typed.length;
  if (start < 0 || start >= index) return null;
  const text = old.slice(0, index) + typed + old.slice(index);
  const before = text.slice(start, start + typed.length);
  const isSame = old.slice(0, start) + before + old.slice(start) === text;
  return isSame ? { start, typed: before } : null;
}

const corrected = new WeakSet<CollabTextNode>();

/** Lexical exports neither the class of its text nodes nor its comparison, so this changes the class of a live one. */
function correctTextNodes({ collabNodeMap }: Binding) {
  for (const node of collabNodeMap.values()) {
    if (!('_text' in node)) continue;
    const textNodes = Object.getPrototypeOf(node) as CollabTextNode;
    if (corrected.has(textNodes)) return;
    corrected.add(textNodes);
    const { spliceText } = textNodes;
    textNodes.spliceText = function (index, delCount, typed) {
      const found =
        delCount === 0 && typed !== '' ? $findTyped(this, index, typed) : null;
      if (found) spliceText.call(this, found.start, 0, found.typed);
      else spliceText.call(this, index, delCount, typed);
    };
    return;
  }
}

/**
 * Keeps a word together when someone else types at the same spot. A letter that Yjs has behind the wrong neighbor
 * leaves a gap in the word, and the other person's text goes in there.
 */
export function placeTypedText(doc: Doc) {
  doc.on('beforeTransaction', ({ origin }: Transaction) => {
    // The binding is the origin of every edit made in the editor.
    if (origin && typeof origin === 'object' && 'collabNodeMap' in origin) {
      correctTextNodes(origin as Binding);
    }
  });
}
