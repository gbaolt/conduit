import type { Issue } from '@conduit/contract';
import { Badge } from '@conduit/ui/components/badge';
import { Button } from '@conduit/ui/components/button';
import { cn } from '@conduit/ui/lib/utils';
import { IconUser } from '@tabler/icons-react';

import { UserAvatar } from '@/components/user-avatar';

import { useIssueMember } from '../../hooks/use-issue-member';
import {
  formatDueDate,
  issuePriorityLabels,
  issueStatusLabels,
} from '../../lib/issue-fields';
import { IssuePriorityIcon } from '../issue-priority-icon';
import { IssueStatusIcon } from '../issue-status-icon';

export function IssueRowAssignee({
  issue,
  member,
}: {
  issue: Issue;
  member: ReturnType<typeof useIssueMember>;
}) {
  if (!issue.assigneeId) {
    return (
      <span
        aria-hidden
        className="text-muted-foreground flex size-6 shrink-0 items-center justify-center rounded-full border border-dashed"
      >
        <IconUser className="size-3.5" />
      </span>
    );
  }
  return (
    <UserAvatar
      name={member?.name ?? '?'}
      image={member?.image}
      className="size-6"
    />
  );
}

/** One issue. The whole row is the control that opens it. */
export function IssueListRow({
  issue,
  selected,
  onOpen,
}: {
  issue: Issue;
  selected: boolean;
  onOpen: (key: string) => void;
}) {
  const member = useIssueMember(issue.roomId, issue.assigneeId);
  return (
    <Button
      variant="ghost"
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
      aria-current={selected || undefined}
      data-selected={selected || undefined}
      data-issue-key={issue.key}
      className="focus-visible:ring-ring data-selected:bg-primary/5 data-selected:hover:bg-primary/10 h-auto min-h-11 w-full justify-start gap-3 rounded-none border-b px-4 py-2 font-normal focus-visible:ring-2 focus-visible:ring-inset active:not-aria-[haspopup]:scale-none data-selected:shadow-[inset_2px_0_0_var(--primary)] sm:px-6 sm:py-0"
      onClick={() => onOpen(issue.key)}
    >
      {/* Below sm the row is two lines, key and labels over the title. From sm it is one line. */}
      <span className="flex min-w-0 flex-1 flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-3">
        <span className="flex min-w-0 flex-wrap items-center gap-2 sm:contents">
          <IssuePriorityIcon priority={issue.priority} />
          <span className="text-muted-foreground shrink-0 text-left tabular-nums sm:w-16">
            {issue.key}
          </span>
          <IssueStatusIcon status={issue.status} className="hidden sm:block" />
          {issue.labels.length > 0 && (
            <span className="flex min-w-0 flex-wrap items-center gap-2 sm:order-last sm:flex-nowrap">
              {issue.labels.map((label) => (
                <Badge key={label.id} variant="outline" className="label-badge">
                  <span
                    aria-hidden
                    className="size-2 rounded-full"
                    style={{ backgroundColor: label.color }}
                  />
                  {label.name}
                </Badge>
              ))}
            </span>
          )}
        </span>
        <span className="w-full min-w-0 truncate text-left sm:w-auto sm:flex-1">
          {issue.title}
        </span>
      </span>
      {/* Fixed columns, so every row's date and avatar line up, also when a row has no date. */}
      <span
        className={cn(
          'text-muted-foreground w-12 shrink-0 text-right text-xs tabular-nums',
          !issue.dueDate && 'hidden sm:inline'
        )}
      >
        {issue.dueDate && formatDueDate(issue.dueDate)}
      </span>
      <IssueRowAssignee member={member} issue={issue} />
    </Button>
  );
}
