import { Button } from '@conduit/ui/components/button';
import { DialogFooter } from '@conduit/ui/components/dialog';
import { Label } from '@conduit/ui/components/label';
import {
  NumberInput,
  NumberInputControl,
} from '@conduit/ui/components/number-input';
import { INSERT_TABLE_COMMAND } from '@lexical/table';
import type { LexicalEditor } from 'lexical';
import type { JSX } from 'react';
import { useState } from 'react';

/** Every table starts with a header row and no header column, which is what Markdown can hold. */
export function insertTable(
  editor: LexicalEditor,
  size: { columns: string; rows: string }
) {
  editor.dispatchCommand(INSERT_TABLE_COMMAND, {
    ...size,
    includeHeaders: { rows: true, columns: false },
  });
}

export function InsertTableDialog({
  activeEditor,
  onClose,
}: {
  activeEditor: LexicalEditor;
  onClose: () => void;
}): JSX.Element {
  const [rows, setRows] = useState('3');
  const [columns, setColumns] = useState('3');
  const row = Number(rows);
  const column = Number(columns);
  const isDisabled = !(row > 0 && row <= 500 && column > 0 && column <= 50);

  const onClick = () => {
    insertTable(activeEditor, { columns, rows });
    onClose();
    activeEditor.focus();
  };

  return (
    <>
      <div className="grid gap-2">
        <Label htmlFor="table-modal-rows">Rows</Label>
        <NumberInput
          className="w-full min-w-0"
          min={1}
          max={500}
          value={rows === '' ? null : Number(rows)}
          onValueChange={(value) => setRows(value?.toString() ?? '')}
        >
          <NumberInputControl
            id="table-modal-rows"
            placeholder="# of rows (1-500)"
            data-test-id="table-modal-rows"
          />
        </NumberInput>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="table-modal-columns">Columns</Label>
        <NumberInput
          className="w-full min-w-0"
          min={1}
          max={50}
          value={columns === '' ? null : Number(columns)}
          onValueChange={(value) => setColumns(value?.toString() ?? '')}
        >
          <NumberInputControl
            id="table-modal-columns"
            placeholder="# of columns (1-50)"
            data-test-id="table-modal-columns"
          />
        </NumberInput>
      </div>
      <DialogFooter data-test-id="table-model-confirm-insert">
        <Button disabled={isDisabled} onClick={onClick}>
          Confirm
        </Button>
      </DialogFooter>
    </>
  );
}
