'use client';

import type { Issue, IssueStatus } from '@conduit/contract';
import { transferLists } from '@conduit/ui/lib/transfer';
import { cn } from '@conduit/ui/lib/utils';
import { usePart, usePrimitive } from '@ui-sdk/react/primitive';
import type { ReactNode } from 'react';

import { positionForDrop } from '@/services/issues/order';

import { IssueTransferContext } from '../../hooks/use-issue-transfer';
import { issuesByStatus } from '../../lib/issue-commands';
import { issueStatusLabels } from '../../lib/issue-fields';
import { useIssueScope } from './issue-command-scope';

/**
 * Shared drag and keyboard reorder provider for room Board and List.
 * Drops within or across statuses save both `status` and `position` against the issue's revision.
 */
export function IssueTransfer({
  issues,
  statuses,
  label,
  className,
  children,
}: {
  issues: Issue[];
  statuses: readonly IssueStatus[];
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const { save } = useIssueScope();
  const byKey = new Map(issues.map((issue) => [issue.key, issue]));
  const initialLists = issuesByStatus(issues, statuses);

  const transfer = usePrimitive(transferLists, {
    value: initialLists,
    items: issues.map((issue) => ({
      value: issue.key,
      label: `${issue.key} ${issue.title}`,
    })),
    lists: statuses.map((status) => ({
      value: status,
      label: issueStatusLabels[status],
    })),
    reorder: true,
    accepts: (key) => byKey.has(key),
    onValueChange: (nextLists, { key, from, to, index, cancel }) => {
      const issue = byKey.get(key);
      if (!issue) return cancel();
      const fromIndex = initialLists[from as IssueStatus]?.indexOf(key) ?? -1;
      if (from === to && fromIndex === index) return cancel();
      const targetIds = (nextLists[to] ?? []).flatMap(
        (eachKey) => byKey.get(eachKey)?.id ?? []
      );
      const position = positionForDrop(targetIds, issue.id, index);
      save(issue, { status: to as IssueStatus, position });
    },
  });

  return (
    <IssueTransferContext value={transfer}>
      {usePart(
        transfer,
        'root',
        {},
        {
          'aria-label': label,
          className,
          children,
        },
        'div'
      )}
    </IssueTransferContext>
  );
}

/** Visible insertion bar rendered at the active landing slot during pointer drag or keyboard move. */
export function IssueTransferIndicator({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      data-drop-indicator=""
      className={cn(
        'bg-primary pointer-events-none h-0.5 rounded-full',
        className
      )}
    />
  );
}
