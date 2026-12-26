import { buildEditorFromExtensions } from '@lexical/extension';
import {
  $isTableCellNode,
  $isTableNode,
  $isTableRowNode,
  TableCellHeaderStates,
  TableExtension,
} from '@lexical/table';
import { $getRoot, defineExtension } from 'lexical';
import { expect, it } from 'vitest';

import {
  createBlockOptions,
  createTableOptions,
} from '@/components/editor/blocks/menus';

it('offers the 16 blocks in the order a document is built', () => {
  const options = createBlockOptions({
    onPickMessage: () => {},
    onPickIssue: () => {},
  });
  expect(options.map(({ id, title }) => [id, title])).toEqual([
    ['paragraph', 'Paragraph'],
    ['h1', 'Heading 1'],
    ['h2', 'Heading 2'],
    ['h3', 'Heading 3'],
    ['bullet', 'Bulleted List'],
    ['number', 'Numbered List'],
    ['check', 'Check List'],
    ['quote', 'Quote'],
    ['callout', 'Callout'],
    ['toggle', 'Toggle'],
    ['code', 'Code'],
    ['divider', 'Divider'],
    ['table', 'Table'],
    ['columns', 'Columns Layout'],
    ['message', 'Message'],
    ['issue', 'Issue'],
  ]);
});

it('makes a table with a header row and no header column from /3x4', () => {
  using editor = buildEditorFromExtensions(
    defineExtension({ name: 'test', dependencies: [TableExtension] })
  );
  editor.update(() => $getRoot().selectEnd(), { discrete: true });

  const [option] = createTableOptions({ queryString: '3x4' });
  editor.update(() => option?.onSelect('3x4', editor, () => {}), {
    discrete: true,
  });

  const rows = editor.read(() =>
    $getRoot()
      .getChildren()
      .filter($isTableNode)
      .flatMap((table) => table.getChildren().filter($isTableRowNode))
      .map((row) =>
        row
          .getChildren()
          .filter($isTableCellNode)
          .map((cell) =>
            cell.getHeaderStyles() === TableCellHeaderStates.NO_STATUS
              ? 'cell'
              : 'header'
          )
      )
  );
  expect(rows).toEqual([
    ['header', 'header', 'header', 'header'],
    ['cell', 'cell', 'cell', 'cell'],
    ['cell', 'cell', 'cell', 'cell'],
  ]);
});
