'use client';

import type { Issue, IssueStatus } from '@conduit/contract';
import { buttonVariants } from '@conduit/ui/components/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@conduit/ui/components/collapsible';
import { cn } from '@conduit/ui/lib/utils';
import { IconChevronDown } from '@tabler/icons-react';
import { Fragment, useCallback, useId, useState } from 'react';

import {
  useIssueTransfer,
  useIssueTransferState,
} from '../../hooks/use-issue-transfer';
import {
  groupIssuesByStatus,
  issueStatusLabels,
  listStatuses,
} from '../../lib/issue-fields';
import { IssueStatusIcon } from '../issue-status-icon';
import { IssueCommandScope } from './issue-command-scope';
import { IssueListRow } from './issue-list-row';
import { IssueTransfer, IssueTransferIndicator } from './issue-transfer';

const REORDER_INSTRUCTIONS =
  'Press Enter to open. Press S, P, A or L to change status, priority, assignee or labels. To reorder or move the issue, press Space, use the arrow keys to choose a position or status group, then Space to drop it or Escape to cancel.';

function IssueListGroup({
  status,
  issues,
  selectedKey,
  describedBy,
  showEmptyTarget,
  onOpen,
}: {
  status: IssueStatus;
  issues: Issue[];
  selectedKey: string | null;
  describedBy?: string;
  showEmptyTarget: boolean;
  onOpen: (key: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const transfer = useIssueTransfer();
  const over = useIssueTransferState(
    (each, state) =>
      each.api.over(state) === status ||
      each.api.placement(state)?.list === status
  );
  const placementIndex = useIssueTransferState((each, state) => {
    const placement = each.api.placement(state);
    return placement?.list === status ? placement.index : -1;
  });
  const bind = useCallback(
    (el: HTMLDivElement | null) =>
      (el && transfer?.api.bindList(el, status)) || undefined,
    [transfer, status]
  );
  const label = issueStatusLabels[status];
  const expanded =
    open || Boolean(over) || (showEmptyTarget && issues.length === 0);

  return (
    <div
      ref={bind}
      data-issue-group={status}
      data-over={over || undefined}
      className="data-over:bg-primary/5 data-over:ring-primary/40 data-over:ring-2 data-over:ring-inset"
    >
      <Collapsible open={expanded} onOpenChange={setOpen}>
        <CollapsibleTrigger
          className={cn(
            buttonVariants({ variant: 'ghost' }),
            'bg-muted/50 group/group focus-visible:ring-ring h-9 w-full justify-start gap-2 rounded-none border-b px-4 focus-visible:ring-2 focus-visible:ring-inset active:not-aria-[haspopup]:scale-none sm:px-6'
          )}
        >
          <IconChevronDown
            aria-hidden
            className="text-muted-foreground -rotate-90 transition-transform group-aria-expanded/group:rotate-0"
          />
          <IssueStatusIcon status={status} />
          {label}
          <span className="text-muted-foreground tabular-nums">
            {issues.length}
          </span>
        </CollapsibleTrigger>
        <CollapsibleContent>
          {issues.map((issue, index) => (
            <Fragment key={issue.id}>
              {placementIndex === index && (
                <IssueTransferIndicator className="mx-4 sm:mx-6" />
              )}
              <IssueListRow
                issue={issue}
                selected={issue.key === selectedKey}
                describedBy={describedBy}
                onOpen={onOpen}
              />
            </Fragment>
          ))}
          {issues.length === 0 && showEmptyTarget && (
            <div
              aria-hidden
              data-empty-drop-target=""
              className="border-border text-muted-foreground mx-4 my-2 flex h-10 items-center justify-center rounded-md border border-dashed text-xs sm:mx-6"
            >
              Drop to move to {label}
            </div>
          )}
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

function IssueListGroups({
  issues,
  selectedKey,
  onOpen,
}: {
  issues: Issue[];
  selectedKey: string | null;
  onOpen: (key: string) => void;
}) {
  const instructionsId = useId();
  const editable = useIssueTransfer() !== null;
  const shown = useIssueTransferState((transfer, state) =>
    transfer.api.transfer.lists(state)
  ) as Record<IssueStatus, string[]> | undefined;
  const isMoving = useIssueTransferState((_, state) =>
    Boolean(state.moving?.keys.length)
  );
  const byKey = new Map(issues.map((issue) => [issue.key, issue]));

  const groups =
    editable && shown
      ? listStatuses.flatMap((status) => {
          const groupIssues = (shown[status] ?? []).flatMap(
            (key) => byKey.get(key) ?? []
          );
          if (!isMoving && groupIssues.length === 0) return [];
          return [{ status, issues: groupIssues }];
        })
      : groupIssuesByStatus(issues);

  return (
    <>
      {groups.map((group) => (
        <IssueListGroup
          key={group.status}
          status={group.status}
          issues={group.issues}
          selectedKey={selectedKey}
          describedBy={editable ? instructionsId : undefined}
          showEmptyTarget={Boolean(isMoving)}
          onOpen={onOpen}
        />
      ))}
      {editable && (
        <span id={instructionsId} hidden>
          {REORDER_INSTRUCTIONS}
        </span>
      )}
    </>
  );
}

/**
 * The issues grouped by status, open work first. Every group starts expanded. J, K and the arrows move between
 * rows, and S, P, A and L change the focused issue. When `reorderable` is true in a room, rows also drag or move
 * with Space and the arrow keys within and across status groups.
 */
export function IssueList({
  issues,
  selectedKey,
  onOpen,
  canEdit,
  reorderable = false,
}: {
  issues: Issue[];
  selectedKey: string | null;
  onOpen: (key: string) => void;
  canEdit?: boolean;
  /** Enables pointer and keyboard manual reordering within and across status groups (room list only). */
  reorderable?: boolean;
}) {
  const canReorder = reorderable && canEdit !== false;
  const groups = (
    <IssueListGroups
      issues={issues}
      selectedKey={selectedKey}
      onOpen={onOpen}
    />
  );

  return (
    <IssueCommandScope
      issues={issues}
      layout="list"
      canEdit={canEdit}
      onOpen={onOpen}
    >
      {canReorder ? (
        <IssueTransfer
          issues={issues}
          statuses={listStatuses}
          label="Issue list"
          className="flex flex-col"
        >
          {groups}
        </IssueTransfer>
      ) : (
        groups
      )}
    </IssueCommandScope>
  );
}
