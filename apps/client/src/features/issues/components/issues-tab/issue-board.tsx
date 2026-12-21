'use client';

import type { Issue, IssueStatus } from '@conduit/contract';
import { transferLists } from '@conduit/ui/lib/transfer';
import { usePart, usePrimitive } from '@ui-sdk/react/primitive';
import { type ReactNode, useId } from 'react';

import {
  IssueBoardTransferContext,
  useIssueBoardState,
  useIssueBoardTransfer,
} from '../../hooks/use-issue-board';
import { boardColumns, issueColumns } from '../../lib/issue-commands';
import { issueStatusLabels } from '../../lib/issue-fields';
import { IssueBoardColumn } from './issue-board-column';
import { IssueCommandScope, useIssueScope } from './issue-command-scope';

const INSTRUCTIONS =
  'Press Enter to open. Press S, P, A or L to change status, priority, assignee or labels. To move the issue, press Space, use the arrow keys to choose a column, then Space to drop it or Escape to cancel.';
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
  const shown = useIssueBoardState((transfer, state) =>
    transfer.api.transfer.lists(state)
  ) as Record<IssueStatus, string[]> | undefined;
  const columns = shown ?? issueColumns(issues);
  const editable = useIssueBoardTransfer() !== null;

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

function IssueBoardDnd({
  issues,
  children,
}: {
  issues: Issue[];
  children: ReactNode;
}) {
  const { save } = useIssueScope();
  const byKey = new Map(issues.map((issue) => [issue.key, issue]));
  const transfer = usePrimitive(transferLists, {
    value: issueColumns(issues),
    items: issues.map((issue) => ({
      value: issue.key,
      label: `${issue.key} ${issue.title}`,
    })),
    lists: boardColumns.map((status) => ({
      value: status,
      label: issueStatusLabels[status],
    })),
    accepts: (key) => byKey.has(key),
    onValueChange: (_lists, { key, from, to, cancel }) => {
      const issue = byKey.get(key);
      // A column keeps the server's order, so only a drop on another column saves.
      if (!issue || from === to) return cancel();
      save(issue, { status: to as IssueStatus });
    },
  });

  return (
    <IssueBoardTransferContext value={transfer}>
      {usePart(
        transfer,
        'root',
        {},
        {
          'aria-label': 'Issue board',
          className: 'flex min-h-0 flex-1 flex-col',
          children,
        },
        'div'
      )}
    </IssueBoardTransferContext>
  );
}

/**
 * Every status as a column, empty ones too. Cards drag to another column, or move with Space and the arrow keys,
 * which saves the new status against the revision on screen. A read-only or archived board only opens cards.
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
        <IssueBoardDnd issues={issues}>{columns}</IssueBoardDnd>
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
