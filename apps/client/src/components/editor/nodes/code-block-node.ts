import { $isCodeNode, CodeNode } from '@lexical/code';
import type { TriggerFn } from '@lexical/react/LexicalTypeaheadMenuPlugin';
import {
  $createLineBreakNode,
  $createTabNode,
  $createTextNode,
  $getDocument,
  $getSelection,
  $hasUpdateTag,
  $isRangeSelection,
  $isTabNode,
  $isTextNode,
  type BaseSelection,
  type EditorConfig,
  type LexicalNode,
  PASTE_TAG,
  type RangeSelection,
  setDOMUnmanaged,
  type TextNode,
} from 'lexical';

/** Where `CodeBlockPlugin` portals the language header and buttons. */
export const CODE_BLOCK_CHROME = '[data-slot="code-block-chrome"]';

function codeOf(figure: HTMLElement) {
  return figure.querySelector<HTMLElement>(
    '[data-slot="code-block-content"] > code'
  )!;
}

/** Whether a node is inside a code block or carries inline code formatting. */
export function $isCodeText(node: LexicalNode | null | undefined): boolean {
  if (!node) return false;
  if ($isCodeNode(node) || $isCodeNode(node.getParent())) return true;
  return $isTextNode(node) && node.hasFormat('code');
}

/** Whether either end of the selection sits inside a code block. */
export function $isSelectionInCode(selection: BaseSelection | null): boolean {
  if (!$isRangeSelection(selection)) return false;
  const anchor = selection.anchor.getNode();
  const focus = selection.focus.getNode();
  return (
    $isCodeNode(anchor) ||
    $isCodeNode(anchor.getParent()) ||
    $isCodeNode(focus) ||
    $isCodeNode(focus.getParent())
  );
}

/** Whether both ends of the selection sit inside the same code block. */
export function $isRangeEntirelyInCode(
  selection: BaseSelection | null
): selection is RangeSelection {
  if (!$isRangeSelection(selection)) return false;
  const anchorNode = selection.anchor.getNode();
  const anchorCode = $isCodeNode(anchorNode)
    ? anchorNode
    : anchorNode.getParent();
  const focusNode = selection.focus.getNode();
  const focusCode = $isCodeNode(focusNode) ? focusNode : focusNode.getParent();
  return $isCodeNode(anchorCode) && anchorCode.is(focusCode);
}

/** Wraps a typeahead trigger so it never opens while the caret is inside a code block. */
export function excludeCodeTrigger(triggerFn: TriggerFn): TriggerFn {
  return (text, editor) => {
    if ($isSelectionInCode($getSelection())) return null;
    return triggerFn(text, editor);
  };
}

/**
 * A code block in the markup of `CodeBlock`, so `styles/code.css` frames it as it frames a sent message.
 * The text stays editable in the inner `<code>`.
 */
export class CodeBlockNode extends CodeNode {
  $config() {
    return this.config('code-block', { extends: CodeNode });
  }

  createDOM(config: EditorConfig) {
    const document = $getDocument();
    const figure = document.createElement('figure');
    figure.className = 'code-block not-typeset';
    figure.dataset.slot = 'code-block';

    const chrome = document.createElement('div');
    chrome.dataset.slot = 'code-block-chrome';
    chrome.contentEditable = 'false';
    // Keeps the caret in the code when a header button is clicked.
    chrome.addEventListener('mousedown', (event) => event.preventDefault());
    setDOMUnmanaged(chrome);

    const panel = document.createElement('div');
    panel.className = 'code-block-panel';
    const pre = document.createElement('pre');
    pre.dir = 'ltr';
    pre.dataset.slot = 'code-block-content';
    pre.append(super.createDOM(config));
    panel.append(pre);

    figure.append(chrome, panel);
    return figure;
  }

  updateDOM(prevNode: this, dom: HTMLElement, config: EditorConfig) {
    return super.updateDOM(prevNode, codeOf(dom), config);
  }

  getDOMSlot(element: HTMLElement) {
    return super.getDOMSlot(element).withElement(codeOf(element));
  }

  // Preserves leading tabs and spaces on Enter for both plain TextNodes and legacy CodeHighlightNodes.
  insertNewAfter(selection: RangeSelection, _restoreSelection = true) {
    const { anchor, focus } = selection;
    const firstPoint = anchor.isBefore(focus) ? anchor : focus;
    const firstSelectionNode = firstPoint.getNode();
    if ($isTextNode(firstSelectionNode)) {
      let node: LexicalNode | null = firstSelectionNode;
      while (node) {
        const prev: LexicalNode | null = node.getPreviousSibling();
        if (prev && $isTextNode(prev)) {
          node = prev;
        } else {
          break;
        }
      }
      const insertNodes: TextNode[] = [];
      if (!$hasUpdateTag(PASTE_TAG)) {
        while (node) {
          if ($isTabNode(node)) {
            insertNodes.push($createTabNode());
            node = node.getNextSibling();
          } else if ($isTextNode(node)) {
            let spaces = 0;
            const text = node.getTextContent();
            const textSize = node.getTextContentSize();
            while (spaces < textSize && text[spaces] === ' ') {
              spaces++;
            }
            if (spaces !== 0) {
              insertNodes.push($createTextNode(' '.repeat(spaces)));
            }
            if (spaces !== textSize) {
              break;
            }
            node = node.getNextSibling();
          } else {
            break;
          }
        }
      }
      const split = firstSelectionNode.splitText(anchor.offset)[0]!;
      const x = anchor.offset === 0 ? 0 : 1;
      const index = split.getIndexWithinParent() + x;
      const codeNode = firstSelectionNode.getParentOrThrow();
      codeNode.splice(index, 0, [$createLineBreakNode(), ...insertNodes]);
      const last = insertNodes[insertNodes.length - 1];
      if (last) {
        last.select();
      } else if (anchor.offset === 0) {
        split.selectPrevious();
      } else {
        split.getNextSibling()?.selectNext(0, 0);
      }
      return null;
    }
    if ($isCodeNode(firstSelectionNode)) {
      const { offset } = selection.anchor;
      firstSelectionNode.splice(offset, 0, [$createLineBreakNode()]);
      firstSelectionNode.select(offset + 1, offset + 1);
    }
    return null;
  }
}
