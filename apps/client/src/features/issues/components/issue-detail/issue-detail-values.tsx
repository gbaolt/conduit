import type { Issue } from '@conduit/contract';
import { Badge } from '@conduit/ui/components/badge';
import { cn } from '@conduit/ui/lib/utils';
import { IconCalendar } from '@tabler/icons-react';
import type { ReactNode } from 'react';

import { UserAvatar } from '@/components/user-avatar';

import { useIssueMember } from '../../hooks/use-issue-member';
import {
  formatDueDate,
  isIssueOverdue,
  issuePriorityLabels,
  issueStatusLabels,
} from '../../lib/issue-fields';
import { IssueLabelDot, labelKey } from '../issue-fields/issue-label-dot';
import { IssuePriorityIcon } from '../issue-priority-icon';
import { IssueStatusIcon } from '../issue-status-icon';

function IssueDetailValue({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <li className="flex max-w-full">
      <Badge
        variant="outline"
        className={cn(
          'h-auto min-h-7 max-w-full gap-1.5 rounded-md text-[0.8rem] font-normal whitespace-normal [&>svg]:size-4!',
          className
        )}
      >
        <span className="sr-only">{label}: </span>
        {children}
      </Badge>
    </li>
  );
}

/** The fields for someone who cannot edit: what is set, in full, with no controls. */
export function IssueDetailValues({ issue }: { issue: Issue }) {
  const assignee = useIssueMember(issue.roomId, issue.assigneeId);
  const overdue = isIssueOverdue(issue);

  return (
    <ul aria-label="Issue fields" className="flex flex-wrap gap-1.5 px-2 py-1">
      <IssueDetailValue label="Status">
        <IssueStatusIcon status={issue.status} />
        {issueStatusLabels[issue.status]}
      </IssueDetailValue>
      {issue.priority !== 'NONE' && (
        <IssueDetailValue label="Priority">
          <IssuePriorityIcon priority={issue.priority} />
          {issuePriorityLabels[issue.priority]}
        </IssueDetailValue>
      )}
      {assignee && (
        <IssueDetailValue label="Assignee">
          <UserAvatar
            name={assignee.name}
            image={assignee.image}
            className="size-4 text-[0.625rem]"
          />
          <span className="min-w-0 wrap-anywhere">{assignee.name}</span>
        </IssueDetailValue>
      )}
      {issue.dueDate && (
        <IssueDetailValue
          label={overdue ? 'Due date, overdue' : 'Due date'}
          className={cn(overdue && 'border-destructive/40 text-destructive')}
        >
          <IconCalendar aria-hidden />
          {formatDueDate(issue.dueDate, true)}
        </IssueDetailValue>
      )}
      {issue.labels.map((each) => (
        <IssueDetailValue key={labelKey(each.name)} label="Label">
          <IssueLabelDot color={each.color} />
          <span className="min-w-0 wrap-anywhere">{each.name}</span>
        </IssueDetailValue>
      ))}
    </ul>
  );
}
