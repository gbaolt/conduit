'use client';

import type { Issue, IssueStatus } from '@conduit/contract';
import { useId } from 'react';

import {
  useIssueTransfer,
  useIssueTransferState,
} from '../../hooks/use-issue-transfer';
import { boardColumns, issueColumns } from '../../lib/issue-commands';
import { IssueBoardColumn } from './issue-board-column';
import { IssueCommandScope } from './issue-command-scope';
import { IssueTransfer } from './issue-transfer';

const INSTRUCTIONS =
  'Press Enter to open. Press S, P, A or L to change status, priority, assignee or labels. To move the issue, press Space, use the arrow keys to choose a position or column, then Space to drop it or Escape to cancel.';
const READ_ONLY_INSTRUCTIONS = 'Press Enter to open.';

type BoardProps = {
  issues: Issue[];
  selectedKey: string | null;
  onOpen: (key: string) => void;
  /** Starts a new issue in a column's status. Absent when the viewer cannot create issues. */
  onNew?: (status: IssueStatus) => void;
};

function IssueBoardColumns({ issues, selectedKey, onOpen, onNew }: BoardProps) {
  const id = useId();
  const byKey = new Map(issues.map((issue) => [issue.key, issue]));
  // While a card moves, the columns show where it would land.
  const shown = useIssueTransferState((transfer, state) =>
    transfer.api.transfer.lists(state)
  ) as Record<IssueStatus, string[]> | undefined;
  const columns = shown ?? issueColumns(issues);
  const editable = useIssueTransfer() !== null;

  return (
    <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto p-3 sm:p-4">
      {boardColumns.map((status) => (
        <IssueBoardColumn
          key={status}
          status={status}
          issues={(columns[status] ?? []).flatMap(
            (key) => byKey.get(key) ?? []
          )}
          selectedKey={selectedKey}
          describedBy={id}
          onOpen={onOpen}
          onNew={onNew}
        />
      ))}
      <span id={id} hidden>
        {editable ? INSTRUCTIONS : READ_ONLY_INSTRUCTIONS}
      </span>
    </div>
  );
}

/**
 * Every status as a column, empty ones too. Cards drag within or across columns, or move with Space and the
 * arrow keys, saving status and position against the revision on screen. A read-only board only opens cards.
 */
export function IssueBoard({
  issues,
  selectedKey,
  onOpen,
  onNew,
  canEdit,
}: BoardProps & { canEdit: boolean }) {
  const columns = (
    <IssueBoardColumns
      issues={issues}
      selectedKey={selectedKey}
      onOpen={onOpen}
      onNew={canEdit ? onNew : undefined}
    />
  );
  return (
    <IssueCommandScope
      issues={issues}
      layout="board"
      canEdit={canEdit}
      onOpen={onOpen}
    >
      {canEdit ? (
        <IssueTransfer
          issues={issues}
          statuses={boardColumns}
          label="Issue board"
          className="flex min-h-0 flex-1 flex-col"
        >
          {columns}
        </IssueTransfer>
      ) : (
        <div
          aria-label="Issue board"
          role="group"
          className="flex min-h-0 flex-1 flex-col"
        >
          {columns}
        </div>
      )}
    </IssueCommandScope>
  );
}
