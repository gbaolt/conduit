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

import { createTableOptions } from '@/components/editor/blocks/menus';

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
