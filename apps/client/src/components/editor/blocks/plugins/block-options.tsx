import { $createCodeNode } from '@lexical/code';
import { INSERT_HORIZONTAL_RULE_COMMAND } from '@lexical/extension';
import {
  INSERT_CHECK_LIST_COMMAND,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
} from '@lexical/list';
import { $createHeadingNode, $createQuoteNode } from '@lexical/rich-text';
import { $setBlocksType } from '@lexical/selection';
import { INSERT_TABLE_COMMAND } from '@lexical/table';
import { $findMatchingParent, $insertNodeToNearestRoot } from '@lexical/utils';
import {
  IconChevronRight,
  IconCircleDot,
  IconCode,
  IconColumns3,
  IconH1,
  IconH2,
  IconH3,
  IconInfoSquareRounded,
  IconList,
  IconListCheck,
  IconListNumbers,
  IconMessage,
  IconMinus,
  IconQuote,
  IconTable,
  IconTextSize,
} from '@tabler/icons-react';
import {
  $createParagraphNode,
  $getSelection,
  $isElementNode,
  $isParagraphNode,
  $isRangeSelection,
  type ElementNode,
  type LexicalEditor,
} from 'lexical';

import { $createCalloutNode } from '@/components/editor/blocks/nodes/callout-node';
import {
  $createToggleNode,
  $isToggleTitleNode,
} from '@/components/editor/blocks/nodes/toggle-node';
import { InsertLayoutDialog } from '@/components/editor/blocks/plugins/layout-plugin';
import { ComponentPickerOption } from '@/components/editor/blocks/plugins/picker/component-picker-option';
import { InsertTableDialog } from '@/components/editor/core/plugins/table-plugin';

const turnInto =
  ($createBlock: () => ElementNode) => (_: string, editor: LexicalEditor) =>
    editor.update(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) $setBlocksType(selection, $createBlock);
    });

function $insertCode() {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return;
  if (selection.isCollapsed()) {
    $setBlocksType(selection, () => $createCodeNode());
    return;
  }
  const text = selection.getTextContent();
  selection.insertNodes([$createCodeNode()]);
  selection.insertRawText(text);
}

/** Turns the line into a toggle's title, or adds an empty toggle when the line is not a paragraph. */
function $insertToggle() {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return;
  const block = $findMatchingParent(
    selection.anchor.getNode(),
    (node) => $isElementNode(node) && !node.isInline()
  );
  const toggle = $createToggleNode();
  const title = toggle.getFirstChild();
  if (!$isToggleTitleNode(title)) return;
  if ($isParagraphNode(block)) {
    title.append(...block.getChildren());
    block.replace(toggle);
  } else if ($isToggleTitleNode(block)) {
    // Splitting the toggle around the caret would break it, so the new one goes after it.
    block.getParentOrThrow().insertAfter(toggle);
  } else {
    $insertNodeToNearestRoot(toggle);
  }
  title.selectEnd();
}

/** The `/` menu, in the order a document is usually built. The host opens its own message and issue pickers. */
export function createBlockOptions({
  onPickMessage,
  onPickIssue,
}: {
  onPickMessage: () => void;
  onPickIssue: () => void;
}) {
  return [
    new ComponentPickerOption('Paragraph', {
      icon: <IconTextSize className="size-4" />,
      keywords: ['normal', 'paragraph', 'p', 'text'],
      onSelect: turnInto(() => $createParagraphNode()),
    }),
    new ComponentPickerOption('Heading 1', {
      icon: <IconH1 className="size-4" />,
      keywords: ['heading', 'header', 'h1'],
      onSelect: turnInto(() => $createHeadingNode('h1')),
    }),
    new ComponentPickerOption('Heading 2', {
      icon: <IconH2 className="size-4" />,
      keywords: ['heading', 'header', 'h2'],
      onSelect: turnInto(() => $createHeadingNode('h2')),
    }),
    new ComponentPickerOption('Heading 3', {
      icon: <IconH3 className="size-4" />,
      keywords: ['heading', 'header', 'h3'],
      onSelect: turnInto(() => $createHeadingNode('h3')),
    }),
    new ComponentPickerOption('Bulleted List', {
      icon: <IconList className="size-4" />,
      keywords: ['bulleted list', 'unordered list', 'ul'],
      onSelect: (_, editor) =>
        editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined),
    }),
    new ComponentPickerOption('Numbered List', {
      icon: <IconListNumbers className="size-4" />,
      keywords: ['numbered list', 'ordered list', 'ol'],
      onSelect: (_, editor) =>
        editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined),
    }),
    new ComponentPickerOption('Check List', {
      icon: <IconListCheck className="size-4" />,
      keywords: ['check list', 'todo list'],
      onSelect: (_, editor) =>
        editor.dispatchCommand(INSERT_CHECK_LIST_COMMAND, undefined),
    }),
    new ComponentPickerOption('Quote', {
      icon: <IconQuote className="size-4" />,
      keywords: ['block quote'],
      onSelect: turnInto(() => $createQuoteNode()),
    }),
    new ComponentPickerOption('Callout', {
      icon: <IconInfoSquareRounded className="size-4" />,
      keywords: ['callout', 'note', 'tip', 'warning', 'info'],
      onSelect: turnInto(() => $createCalloutNode()),
    }),
    new ComponentPickerOption('Toggle', {
      icon: <IconChevronRight className="size-4" />,
      keywords: ['toggle', 'collapse', 'fold', 'details', 'expand'],
      onSelect: (_, editor) => editor.update($insertToggle),
    }),
    new ComponentPickerOption('Code', {
      icon: <IconCode className="size-4" />,
      keywords: ['javascript', 'python', 'js', 'codeblock'],
      onSelect: (_, editor) => editor.update($insertCode),
    }),
    new ComponentPickerOption('Divider', {
      icon: <IconMinus className="size-4" />,
      keywords: ['horizontal rule', 'divider', 'hr'],
      onSelect: (_, editor) =>
        editor.dispatchCommand(INSERT_HORIZONTAL_RULE_COMMAND, undefined),
    }),
    new ComponentPickerOption('Table', {
      icon: <IconTable className="size-4" />,
      keywords: ['table', 'grid', 'spreadsheet', 'rows', 'columns'],
      onSelect: (_, editor, showModal) =>
        showModal('Insert Table', (onClose) => (
          <InsertTableDialog activeEditor={editor} onClose={onClose} />
        )),
    }),
    new ComponentPickerOption('Columns Layout', {
      icon: <IconColumns3 className="size-4" />,
      keywords: ['columns', 'layout', 'grid'],
      onSelect: (_, editor, showModal) =>
        showModal('Insert Columns Layout', (onClose) => (
          <InsertLayoutDialog activeEditor={editor} onClose={onClose} />
        )),
    }),
    new ComponentPickerOption('Message', {
      icon: <IconMessage className="size-4" />,
      keywords: ['message', 'embed', 'quote message', 'link'],
      onSelect: onPickMessage,
    }),
    new ComponentPickerOption('Issue', {
      icon: <IconCircleDot className="size-4" />,
      keywords: ['issue', 'embed', 'task', 'ticket'],
      onSelect: onPickIssue,
    }),
  ];
}

/** Sized tables for a query such as `3x4`, or `3` for 3 rows with 1 to 10 columns. */
export function createTableOptions({ queryString }: { queryString: string }) {
  const [, rows, typedColumns] =
    queryString.match(/^([1-9]\d?)(?:x([1-9]\d?)?)?$/) ?? [];
  if (!rows) return [];
  const columnChoices = typedColumns
    ? [typedColumns]
    : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(String);

  return columnChoices.map(
    (columns) =>
      new ComponentPickerOption(`${rows}x${columns} Table`, {
        icon: <IconTable className="size-4" />,
        keywords: ['table'],
        onSelect: (_, editor) =>
          editor.dispatchCommand(INSERT_TABLE_COMMAND, { columns, rows }),
      })
  );
}
