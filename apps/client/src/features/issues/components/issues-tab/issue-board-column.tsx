'use client';

import type { Issue, IssueStatus } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import { IconPlus } from '@tabler/icons-react';
import { useCallback } from 'react';

import {
  useIssueBoardState,
  useIssueBoardTransfer,
} from '../../hooks/use-issue-board';
import { issueStatusLabels } from '../../lib/issue-fields';
import { IssueStatusIcon } from '../issue-status-icon';
import { IssueBoardCard } from './issue-board-card';

/**
 * One status, in a lane that holds its header and cards. It shows even with no issues, so a card can always be
 * dropped on it. The plus starts a new issue in this status.
 */
export function IssueBoardColumn({
  status,
  issues,
  selectedKey,
  describedBy,
  onOpen,
  onNew,
}: {
  status: IssueStatus;
  issues: Issue[];
  selectedKey: string | null;
  describedBy?: string;
  onOpen: (key: string) => void;
  onNew?: (status: IssueStatus) => void;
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
      className="bg-muted/50 data-over:bg-primary/5 data-over:ring-primary/40 flex w-72 shrink-0 flex-col gap-2 rounded-lg border p-2 data-over:ring-2 sm:w-auto sm:min-w-48 sm:flex-1"
    >
      <div className="flex h-8 items-center gap-2 ps-1.5">
        <span
          aria-hidden
          className="flex min-w-0 flex-1 items-center gap-2 text-sm font-medium"
        >
          <IssueStatusIcon status={status} />
          <span className="truncate">{label}</span>
          <span className="text-muted-foreground font-normal tabular-nums">
            {issues.length}
          </span>
        </span>
        {onNew && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`New ${label} issue`}
            onClick={() => onNew(status)}
          >
            <IconPlus />
          </Button>
        )}
      </div>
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
