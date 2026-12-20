'use client';

import type { Issue, IssueStatus } from '@conduit/contract';
import { useCallback } from 'react';

import { issueStatusLabels } from '../../lib/issue-fields';
import { IssueStatusIcon } from '../issue-status-icon';
import { IssueBoardCard } from './issue-board-card';
import {
  useIssueBoardState,
  useIssueBoardTransfer,
} from './issue-board-transfer';

/** One status. It shows even with no issues, so a card can always be dropped on it. */
export function IssueBoardColumn({
  status,
  issues,
  selectedKey,
  describedBy,
  onOpen,
}: {
  status: IssueStatus;
  issues: Issue[];
  selectedKey: string | null;
  describedBy?: string;
  onOpen: (key: string) => void;
}) {
  const transfer = useIssueBoardTransfer();
  const over = useIssueBoardState(
    (each, state) => each.api.over(state) === status
  );
  const bind = useCallback(
    (el: HTMLDivElement | null) =>
      (el && transfer?.api.bindList(el, status)) || undefined,
    [transfer, status]
  );
  const label = issueStatusLabels[status];

  return (
    <div
      ref={bind}
      role="group"
      aria-label={`${label}, ${issues.length} ${issues.length === 1 ? 'issue' : 'issues'}`}
      data-issue-column={status}
      data-over={over || undefined}
      className="data-over:bg-primary/5 data-over:ring-primary/40 flex w-72 shrink-0 flex-col gap-2 rounded-lg p-2 data-over:ring-2 sm:w-auto sm:min-w-56 sm:flex-1"
    >
      <span
        aria-hidden
        className="flex h-8 items-center gap-2 px-1 text-sm font-medium"
      >
        <IssueStatusIcon status={status} />
        {label}
        <span className="text-muted-foreground font-normal tabular-nums">
          {issues.length}
        </span>
      </span>
      {issues.map((issue) => (
        <IssueBoardCard
          key={issue.id}
          issue={issue}
          selected={issue.key === selectedKey}
          describedBy={describedBy}
          onOpen={onOpen}
        />
      ))}
    </div>
  );
}
