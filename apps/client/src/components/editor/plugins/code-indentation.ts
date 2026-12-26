import { $isCodeNode, CodeHighlightNode } from '@lexical/code';
import { mergeRegister } from '@lexical/utils';
import {
  $createLineBreakNode,
  $createPoint,
  $createTabNode,
  $createTextNode,
  $getCaretRange,
  $getCaretRangeInDirection,
  $getSelection,
  $getSiblingCaret,
  $getTextPointCaret,
  $insertNodes,
  $isElementNode,
  $isLineBreakNode,
  $isRangeSelection,
  $isTabNode,
  $isTextNode,
  $normalizeCaret,
  $setSelectionFromCaretRange,
  COMMAND_PRIORITY_HIGH,
  COMMAND_PRIORITY_LOW,
  FORMAT_TEXT_COMMAND,
  getTextDirection,
  INDENT_CONTENT_COMMAND,
  INSERT_TAB_COMMAND,
  KEY_ARROW_DOWN_COMMAND,
  KEY_ARROW_UP_COMMAND,
  KEY_TAB_COMMAND,
  type LexicalCommand,
  type LexicalEditor,
  type LexicalNode,
  MOVE_TO_END,
  MOVE_TO_START,
  OUTDENT_CONTENT_COMMAND,
  type RangeSelection,
  TextNode,
} from 'lexical';

import {
  $isRangeEntirelyInCode,
  $isSelectionInCode,
} from '@/components/editor/nodes/code-block-node';

function $getLastMatchingTextNode(
  anchor: LexicalNode,
  direction: 'previous' | 'next'
): LexicalNode {
  let matchingNode = anchor;
  let caret: ReturnType<typeof $getSiblingCaret> | null = $getSiblingCaret(
    anchor,
    direction
  );
  while (caret && $isTextNode(caret.origin)) {
    matchingNode = caret.origin;
    caret = caret.getAdjacentCaret();
  }
  return matchingNode;
}

function $getFirstTextOfLine(anchor: LexicalNode) {
  return $getLastMatchingTextNode(anchor, 'previous');
}

function $getLastTextOfLine(anchor: LexicalNode) {
  return $getLastMatchingTextNode(anchor, 'next');
}

function $getCodeLineDirection(anchor: LexicalNode) {
  const start = $getFirstTextOfLine(anchor);
  const end = $getLastTextOfLine(anchor);
  let node: LexicalNode | null = start;
  while (node !== null) {
    if ($isTextNode(node) && !$isTabNode(node)) {
      const direction = getTextDirection(node.getTextContent());
      if (direction !== null) return direction;
    }
    if (node === end) break;
    node = node.getNextSibling();
  }
  const parent = start.getParent();
  if ($isElementNode(parent)) {
    const dir = parent.getDirection();
    if (dir === 'ltr' || dir === 'rtl') return dir;
  }
  return null;
}

function $getStartOfLine(anchor: TextNode, offset: number) {
  let last: { node: LexicalNode; offset: number } | null = null;
  let lastNonBlank: { node: TextNode; offset: number } | null = null;
  let node: LexicalNode | null = anchor;
  let nodeOffset = offset;
  let text = anchor.getTextContent();

  while (true) {
    if (nodeOffset === 0) {
      const prevSibling: LexicalNode | null = node.getPreviousSibling();
      if (prevSibling === null) {
        node = null;
        break;
      }
      node = prevSibling;
      if ($isLineBreakNode(node)) {
        last = { node, offset: 1 };
        break;
      }
      if (!$isTextNode(node)) break;
      nodeOffset = Math.max(0, node.getTextContentSize() - 1);
      text = node.getTextContent();
    } else {
      nodeOffset--;
    }
    const ch = text[nodeOffset];
    if ($isTextNode(node) && !$isTabNode(node) && ch !== ' ') {
      lastNonBlank = { node, offset: nodeOffset };
    }
  }

  if (lastNonBlank !== null) return lastNonBlank;
  if (last !== null) return last;
  return null;
}

function $getEndOfLine(anchor: TextNode) {
  return $getLastTextOfLine(anchor);
}

function $getCodeLines(selection: RangeSelection): TextNode[][] {
  const nodes = selection.getNodes();
  const lines: TextNode[][] = [];
  if (nodes.length === 1 && $isCodeNode(nodes[0])) {
    return lines;
  }
  let lastLine: TextNode[] = [];
  for (const node of nodes) {
    if ($isLineBreakNode(node)) {
      if (lastLine.length > 0) {
        lines.push(lastLine);
        lastLine = [];
      }
    } else if ($isTextNode(node)) {
      lastLine.push(node);
    }
  }
  if (lastLine.length > 0) {
    const selectionEnd = selection.isBackward()
      ? selection.anchor
      : selection.focus;
    const lastPoint = $createPoint(lastLine[0]!.getKey(), 0, 'text');
    if (!selectionEnd.is(lastPoint)) {
      lines.push(lastLine);
    }
  }
  return lines;
}

function $handleTab(shiftKey: boolean): LexicalCommand<void> | null {
  const selection = $getSelection();
  if (!$isRangeEntirelyInCode(selection)) return null;

  const indentOrOutdent = !shiftKey
    ? INDENT_CONTENT_COMMAND
    : OUTDENT_CONTENT_COMMAND;
  const tabOrOutdent = !shiftKey ? INSERT_TAB_COMMAND : OUTDENT_CONTENT_COMMAND;
  const { anchor, focus } = selection;
  if (anchor.is(focus)) return tabOrOutdent;

  const codeLines = $getCodeLines(selection);
  if (codeLines.length !== 1) return indentOrOutdent;

  const codeLine = codeLines[0]!;
  const selectionFirst = selection.isBackward() ? focus : anchor;
  const selectionLast = selection.isBackward() ? anchor : focus;
  const firstOfLine = $getFirstTextOfLine(codeLine[0]!);
  const lastOfLine = $getLastTextOfLine(codeLine[0]!);
  const anchorOfLine = $createPoint(firstOfLine.getKey(), 0, 'text');
  const focusOfLine = $createPoint(
    lastOfLine.getKey(),
    lastOfLine.getTextContentSize(),
    'text'
  );

  if (selectionFirst.isBefore(anchorOfLine)) return indentOrOutdent;
  if (focusOfLine.isBefore(selectionLast)) return indentOrOutdent;
  if (
    anchorOfLine.isBefore(selectionFirst) ||
    selectionLast.isBefore(focusOfLine)
  ) {
    return tabOrOutdent;
  }
  return indentOrOutdent;
}

function $handleMultilineIndent(type: LexicalCommand<void>) {
  const selection = $getSelection();
  if (!$isRangeEntirelyInCode(selection)) return false;

  const codeLines = $getCodeLines(selection);
  if (codeLines.length === 0 && selection.isCollapsed()) {
    if (type === INDENT_CONTENT_COMMAND) {
      selection.insertNodes([$createTabNode()]);
    }
    return true;
  }
  if (
    codeLines.length === 0 &&
    type === INDENT_CONTENT_COMMAND &&
    selection.getTextContent() === '\n'
  ) {
    const tabNode = $createTabNode();
    const lineBreakNode = $createLineBreakNode();
    const direction = selection.isBackward() ? 'previous' : 'next';
    selection.insertNodes([tabNode, lineBreakNode]);
    $setSelectionFromCaretRange(
      $getCaretRangeInDirection(
        $getCaretRange(
          $getTextPointCaret(tabNode, 'next', 0),
          $normalizeCaret($getSiblingCaret(lineBreakNode, 'next'))
        ),
        direction
      )
    );
    return true;
  }

  for (let i = 0; i < codeLines.length; i++) {
    const line = codeLines[i]!;
    if (line.length === 0) continue;
    let firstOfLine: LexicalNode = line[0]!;
    if (i === 0) {
      firstOfLine = $getFirstTextOfLine(firstOfLine);
    }
    if (type === INDENT_CONTENT_COMMAND) {
      const tabNode = $createTabNode();
      firstOfLine.insertBefore(tabNode);
      if (i === 0) {
        const anchorKey = selection.isBackward() ? 'focus' : 'anchor';
        const anchorLine = $createPoint(firstOfLine.getKey(), 0, 'text');
        if (selection[anchorKey].is(anchorLine)) {
          selection[anchorKey].set(tabNode.getKey(), 0, 'text');
        }
      }
    } else if ($isTabNode(firstOfLine)) {
      firstOfLine.remove();
    }
  }
  return true;
}

function $handleShiftLines(
  type: LexicalCommand<KeyboardEvent>,
  event: KeyboardEvent
) {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return false;
  const { anchor, focus } = selection;
  const anchorOffset = anchor.offset;
  const focusOffset = focus.offset;
  const anchorNode = anchor.getNode();
  const focusNode = focus.getNode();
  const arrowIsUp = type === KEY_ARROW_UP_COMMAND;

  if (
    !$isRangeEntirelyInCode(selection) ||
    !$isTextNode(anchorNode) ||
    !$isTextNode(focusNode)
  ) {
    return false;
  }
  if (!event.altKey) {
    if (selection.isCollapsed()) {
      const codeNode = anchorNode.getParentOrThrow();
      if (
        arrowIsUp &&
        anchorOffset === 0 &&
        anchorNode.getPreviousSibling() === null
      ) {
        if (codeNode.getPreviousSibling() === null) {
          codeNode.selectPrevious();
          event.preventDefault();
          return false;
        }
      } else if (
        !arrowIsUp &&
        anchorOffset === anchorNode.getTextContentSize() &&
        anchorNode.getNextSibling() === null
      ) {
        if (codeNode.getNextSibling() === null) {
          codeNode.selectNext();
          event.preventDefault();
          return false;
        }
      }
    }
    return false;
  }

  const start = anchorNode.isBefore(focusNode)
    ? $getFirstTextOfLine(anchorNode)
    : $getFirstTextOfLine(focusNode);
  const end = anchorNode.isBefore(focusNode)
    ? $getLastTextOfLine(focusNode)
    : $getLastTextOfLine(anchorNode);
  const range = start.getNodesBetween(end);
  for (const node of range) {
    if (!$isTextNode(node) && !$isLineBreakNode(node)) return false;
  }

  event.preventDefault();
  event.stopPropagation();

  const linebreak = arrowIsUp
    ? start.getPreviousSibling()
    : end.getNextSibling();
  if (!$isLineBreakNode(linebreak)) return true;
  const sibling = arrowIsUp
    ? linebreak.getPreviousSibling()
    : linebreak.getNextSibling();
  if (sibling == null) return true;

  let insertionPoint: LexicalNode = sibling;
  if ($isTextNode(sibling) || $isLineBreakNode(sibling)) {
    insertionPoint = arrowIsUp
      ? $getFirstTextOfLine(sibling)
      : $getLastTextOfLine(sibling);
  }
  linebreak.remove();
  for (const node of range) node.remove();
  if (arrowIsUp) {
    for (const node of range) insertionPoint.insertBefore(node);
    insertionPoint.insertBefore(linebreak);
  } else {
    insertionPoint.insertAfter(linebreak);
    insertionPoint = linebreak;
    for (const node of range) {
      insertionPoint.insertAfter(node);
      insertionPoint = node;
    }
  }
  selection.setTextNodeRange(anchorNode, anchorOffset, focusNode, focusOffset);
  return true;
}

function $handleMoveTo(
  type: LexicalCommand<KeyboardEvent>,
  event: KeyboardEvent
) {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return false;
  const { anchor, focus } = selection;
  const anchorNode = anchor.getNode();
  const focusNode = focus.getNode();
  const isMoveToStart = type === MOVE_TO_START;

  if (
    !$isRangeEntirelyInCode(selection) ||
    !$isTextNode(anchorNode) ||
    !$isTextNode(focusNode)
  ) {
    return false;
  }

  const direction = $getCodeLineDirection(focusNode);
  const moveToStart = direction === 'rtl' ? !isMoveToStart : isMoveToStart;
  const originalAnchorKey = anchor.key;
  const originalAnchorOffset = anchor.offset;
  const originalAnchorType = anchor.type;

  if (moveToStart) {
    const start = $getStartOfLine(focusNode, focus.offset);
    if (start !== null) {
      const { node, offset } = start;
      if ($isLineBreakNode(node)) {
        node.selectNext(0, 0);
      } else if ($isTextNode(node)) {
        selection.setTextNodeRange(node, offset, node, offset);
      }
    } else {
      focusNode.getParentOrThrow().selectStart();
    }
  } else {
    const end = $getEndOfLine(focusNode);
    if ($isTextNode(end)) end.select();
  }

  if (event.shiftKey) {
    selection.anchor.set(
      originalAnchorKey,
      originalAnchorOffset,
      originalAnchorType
    );
  }
  event.preventDefault();
  event.stopPropagation();
  return true;
}

/**
 * Registers code-block keyboard commands (Tab, Shift+Tab, Alt+Arrow, Home/End)
 * and code-text guards directly on plain `TextNode`s without ever creating `CodeHighlightNode`s.
 */
export function registerLocalCodeIndentation(editor: LexicalEditor) {
  return mergeRegister(
    editor.registerCommand(
      FORMAT_TEXT_COMMAND,
      () => $isSelectionInCode($getSelection()),
      COMMAND_PRIORITY_HIGH
    ),
    editor.registerNodeTransform(TextNode, (node) => {
      if (node.getFormat() !== 0 && $isCodeNode(node.getParent())) {
        node.setFormat(0);
      }
    }),
    editor.registerNodeTransform(CodeHighlightNode, (node) => {
      if (!$isCodeNode(node.getParent())) {
        node.replace($createTextNode(node.getTextContent()));
      }
    }),
    editor.registerCommand(
      KEY_TAB_COMMAND,
      (event) => {
        const command = $handleTab(event.shiftKey);
        if (command === null) return false;
        event.preventDefault();
        editor.dispatchCommand(command, undefined);
        return true;
      },
      COMMAND_PRIORITY_LOW
    ),
    editor.registerCommand(
      INSERT_TAB_COMMAND,
      () => {
        const selection = $getSelection();
        if (!$isRangeEntirelyInCode(selection)) return false;
        if (selection.isCollapsed()) {
          const anchorNode = selection.anchor.getNode();
          const offset = selection.anchor.offset;
          if ($isTextNode(anchorNode) && !$isTabNode(anchorNode)) {
            const size = anchorNode.getTextContentSize();
            const tabNode = $createTabNode();
            if (offset === 0) {
              anchorNode.insertBefore(tabNode);
              tabNode.selectEnd();
              return true;
            }
            if (offset === size) {
              anchorNode.insertAfter(tabNode);
              tabNode.selectEnd();
              return true;
            }
            // Keep the right tail in the existing TextNode so a concurrent Enter
            // at the end of the line stays after the tail instead of crossing the tab.
            const before = anchorNode.getTextContent().slice(0, offset);
            anchorNode.spliceText(0, offset, '');
            anchorNode.insertBefore($createTextNode(before));
            anchorNode.insertBefore(tabNode);
            tabNode.selectEnd();
            return true;
          }
        }
        $insertNodes([$createTabNode()]);
        return true;
      },
      COMMAND_PRIORITY_LOW
    ),
    editor.registerCommand(
      INDENT_CONTENT_COMMAND,
      () => $handleMultilineIndent(INDENT_CONTENT_COMMAND),
      COMMAND_PRIORITY_LOW
    ),
    editor.registerCommand(
      OUTDENT_CONTENT_COMMAND,
      () => $handleMultilineIndent(OUTDENT_CONTENT_COMMAND),
      COMMAND_PRIORITY_LOW
    ),
    editor.registerCommand(
      KEY_ARROW_UP_COMMAND,
      (event) => {
        const selection = $getSelection();
        if (!$isRangeEntirelyInCode(selection)) return false;
        const { anchor } = selection;
        const anchorNode = anchor.getNode();
        const parent = anchorNode.getParent();
        if (
          selection.isCollapsed() &&
          anchor.offset === 0 &&
          anchorNode.getPreviousSibling() === null &&
          $isCodeNode(parent) &&
          parent.getPreviousSibling() === null
        ) {
          event.preventDefault();
          return true;
        }
        return $handleShiftLines(KEY_ARROW_UP_COMMAND, event);
      },
      COMMAND_PRIORITY_LOW
    ),
    editor.registerCommand(
      KEY_ARROW_DOWN_COMMAND,
      (event) => {
        const selection = $getSelection();
        if (!$isRangeEntirelyInCode(selection)) return false;
        const { anchor } = selection;
        const anchorNode = anchor.getNode();
        if (
          selection.isCollapsed() &&
          anchor.offset === anchorNode.getTextContentSize() &&
          anchorNode.getNextSibling() === null &&
          $isCodeNode(anchorNode.getParentOrThrow()) &&
          anchorNode.getParentOrThrow().getNextSibling() === null
        ) {
          event.preventDefault();
          return true;
        }
        return $handleShiftLines(KEY_ARROW_DOWN_COMMAND, event);
      },
      COMMAND_PRIORITY_LOW
    ),
    editor.registerCommand(
      MOVE_TO_START,
      (event) => $handleMoveTo(MOVE_TO_START, event),
      COMMAND_PRIORITY_LOW
    ),
    editor.registerCommand(
      MOVE_TO_END,
      (event) => $handleMoveTo(MOVE_TO_END, event),
      COMMAND_PRIORITY_LOW
    )
  );
}
