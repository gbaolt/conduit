'use client';

import type { Issue } from '@conduit/contract';
import { Badge } from '@conduit/ui/components/badge';
import { Button } from '@conduit/ui/components/button';
import { holdToDrag } from '@conduit/ui/lib/hold-drag';
import { cn } from '@conduit/ui/lib/utils';
import { IconCalendar } from '@tabler/icons-react';
import { type KeyboardEvent, type PointerEvent, useCallback } from 'react';

import {
  useIssueBoardState,
  useIssueBoardTransfer,
} from '../../hooks/use-issue-board';
import { useIssueMember } from '../../hooks/use-issue-member';
import {
  formatDueDate,
  issuePriorityLabels,
  issueStatusLabels,
} from '../../lib/issue-fields';
import { IssueLabelDot } from '../issue-fields/issue-label-dot';
import { IssuePriorityIcon } from '../issue-priority-icon';
import { IssueRowAssignee } from './issue-list-row';

/**
 * One issue on the board. A click or Enter opens it. On a board the viewer can edit, a mouse drag, a finger held
 * for 250ms or Space picks it up, and a drop on another column changes its status.
 */
export function IssueBoardCard({
  issue,
  selected,
  describedBy,
  onOpen,
}: {
  issue: Issue;
  selected: boolean;
  describedBy?: string;
  onOpen: (key: string) => void;
}) {
  const member = useIssueMember(issue.roomId, issue.assigneeId);
  const transfer = useIssueBoardTransfer();
  const moving = useIssueBoardState((each, state) =>
    each.api.transfer.moving(state, issue.key)
  );
  const dragging = useIssueBoardState((each, state) =>
    each.api.transfer.dragging(state, issue.key)
  );
  const bind = useCallback(
    (el: HTMLButtonElement | null) =>
      (el && transfer?.api.transfer.bindItem(el, issue.key)) || undefined,
    [transfer, issue.key]
  );

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!transfer || event.target !== event.currentTarget) return;
    // Enter opens a card that is not picked up. Space picks it up.
    if (event.key === 'Enter' && !moving) return;
    if (transfer.api.transfer.keydown(event.nativeEvent, issue.key))
      event.preventDefault();
  };
  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (!transfer) return;
    const start = (down: globalThis.PointerEvent) =>
      transfer.api.pointerdown(down, issue.key);
    // A finger picks a card up only after a hold, so a swipe over the cards still scrolls the board.
    if (event.pointerType === 'touch') holdToDrag(event.nativeEvent, start);
    else start(event.nativeEvent);
  };

  return (
    <Button
      ref={bind}
      variant="outline"
      aria-label={`Open ${issue.key} ${issue.title}`}
      aria-description={[
        issueStatusLabels[issue.status],
        issuePriorityLabels[issue.priority],
        ...issue.labels.map((label) => label.name),
        issue.dueDate,
        member?.name ?? (issue.assigneeId ? 'Assigned' : 'Unassigned'),
      ]
        .filter(Boolean)
        .join(', ')}
      aria-describedby={describedBy}
      aria-current={selected || undefined}
      data-issue-key={issue.key}
      data-selected={selected || undefined}
      data-moving={moving || undefined}
      data-dragging={dragging || undefined}
      className={cn(
        'dark:bg-pane hover:bg-muted/50! h-auto w-full flex-col items-stretch gap-2 p-3 text-left font-normal whitespace-normal active:not-aria-[haspopup]:scale-none',
        'data-selected:ring-primary data-moving:ring-ring data-moving:ring-2 data-selected:ring-2',
        'data-drag-preview:cursor-grabbing data-drag-preview:shadow-md data-dragging:not-data-drag-preview:border-dashed data-dragging:not-data-drag-preview:opacity-50'
      )}
      onClick={() => onOpen(issue.key)}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      // A link or an image inside drags natively, which would take the pointer away from the move.
      onDragStart={(event) => event.preventDefault()}
    >
      <span className="text-muted-foreground flex items-center justify-between text-xs tabular-nums">
        {issue.key}
        <IssuePriorityIcon priority={issue.priority} />
      </span>
      <span className="line-clamp-2 min-h-10">{issue.title}</span>
      <span className="flex min-h-6 items-center gap-2">
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
          {issue.labels.map((label) => (
            <Badge
              key={label.id}
              variant="outline"
              className="dark:bg-muted shadow-sm"
            >
              <IssueLabelDot color={label.color} />
              {label.name}
            </Badge>
          ))}
        </span>
        <IssueRowAssignee issue={issue} member={member} />
      </span>
      <span className="text-muted-foreground flex items-center gap-1 text-xs">
        <IconCalendar aria-hidden className="size-3.5" />
        {issue.dueDate ? formatDueDate(issue.dueDate) : '—'}
      </span>
    </Button>
  );
}
