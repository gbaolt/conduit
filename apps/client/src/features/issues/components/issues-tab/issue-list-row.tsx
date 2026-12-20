import type { Issue } from '@conduit/contract';
import { Badge } from '@conduit/ui/components/badge';
import { Button } from '@conduit/ui/components/button';
import { IconUser } from '@tabler/icons-react';

import { UserAvatar } from '@/components/user-avatar';

import {
  formatDueDate,
  issuePriorityLabels,
  issueStatusLabels,
} from '../../lib/issue-fields';
import { IssuePriorityIcon } from '../issue-priority-icon';
import { IssueStatusIcon } from '../issue-status-icon';
import { useIssueMember } from './use-issue-member';

function IssueRowAssignee({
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
      className="focus-visible:ring-ring data-selected:bg-primary/5 data-selected:hover:bg-primary/10 h-11 w-full justify-start gap-3 rounded-none border-b px-6 font-normal focus-visible:ring-2 focus-visible:ring-inset active:not-aria-[haspopup]:scale-none data-selected:shadow-[inset_2px_0_0_var(--primary)]"
      onClick={() => onOpen(issue.key)}
    >
      <IssuePriorityIcon priority={issue.priority} />
      <span className="text-muted-foreground w-16 shrink-0 text-left tabular-nums">
        {issue.key}
      </span>
      <IssueStatusIcon status={issue.status} />
      <span className="min-w-0 flex-1 truncate text-left">{issue.title}</span>
      <span className="flex shrink-0 items-center gap-3">
        {issue.labels.map((label) => (
          <Badge key={label.id} variant="outline">
            <span
              aria-hidden
              className="size-2 rounded-full"
              style={{ backgroundColor: label.color }}
            />
            {label.name}
          </Badge>
        ))}
        {issue.dueDate && (
          <span className="text-muted-foreground text-xs">
            {formatDueDate(issue.dueDate)}
          </span>
        )}
        <IssueRowAssignee member={member} issue={issue} />
      </span>
    </Button>
  );
}
