import type { Issue } from '@conduit/contract';
import { buttonVariants } from '@conduit/ui/components/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@conduit/ui/components/popover';
import { cn } from '@conduit/ui/lib/utils';
import { IconAdjustmentsHorizontal } from '@tabler/icons-react';
import type { ReactNode } from 'react';

import { useIssuePatch } from '../../hooks/use-issue-patch';
import { isIssueOverdue } from '../../lib/issue-fields';
import { IssueAssigneeSelect } from '../issue-fields/issue-assignee-select';
import { IssueDueDatePicker } from '../issue-fields/issue-due-date-picker';
import { IssueLabelsSelect } from '../issue-fields/issue-labels-select';
import { IssuePrioritySelect } from '../issue-fields/issue-priority-select';
import { IssueStatusSelect } from '../issue-fields/issue-status-select';

// A plain inline trigger: sized to its value, with the trailing chevron hidden.
const inline =
  'h-7 w-auto max-w-48 gap-1.5 px-2 has-data-[icon=inline-end]:pe-2 has-data-[icon=inline-start]:ps-2 [&>svg:last-child]:hidden';

function IssueDetailFieldRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-9 items-center gap-2">
      <span className="text-muted-foreground w-20 shrink-0 text-sm">
        {label}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** Every field, each in its existing editor. */
function IssueDetailFieldsPopover({
  issue,
  canEdit,
}: {
  issue: Issue;
  canEdit: boolean;
}) {
  const patch = useIssuePatch(issue);
  const disabled = !canEdit;

  return (
    <Popover>
      <PopoverTrigger
        className={cn(
          buttonVariants({ variant: 'ghost', size: 'sm' }),
          'text-muted-foreground h-7 px-2 font-normal'
        )}
      >
        <IconAdjustmentsHorizontal data-icon="inline-start" />
        Details
      </PopoverTrigger>
      <PopoverContent align="start" aria-label="Issue details" className="w-80">
        <IssueDetailFieldRow label="Status">
          <IssueStatusSelect
            value={issue.status}
            disabled={disabled}
            onValueChange={(status) => patch({ status })}
          />
        </IssueDetailFieldRow>
        <IssueDetailFieldRow label="Priority">
          <IssuePrioritySelect
            value={issue.priority}
            disabled={disabled}
            onValueChange={(priority) => patch({ priority })}
          />
        </IssueDetailFieldRow>
        <IssueDetailFieldRow label="Assignee">
          <IssueAssigneeSelect
            roomId={issue.roomId}
            value={issue.assigneeId}
            disabled={disabled}
            onValueChange={(assigneeId) => patch({ assigneeId })}
          />
        </IssueDetailFieldRow>
        <IssueDetailFieldRow label="Labels">
          <IssueLabelsSelect
            roomId={issue.roomId}
            value={issue.labels}
            disabled={disabled}
            onValueChange={(labels) =>
              patch({
                labels: labels.map(({ name, color }) => ({ name, color })),
              })
            }
          />
        </IssueDetailFieldRow>
        <IssueDetailFieldRow label="Due date">
          <IssueDueDatePicker
            value={issue.dueDate}
            disabled={disabled}
            onValueChange={(dueDate) => patch({ dueDate })}
          />
        </IssueDetailFieldRow>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Status, priority and assignee as inline controls, the due date while it is overdue, and every field under
 * Details. Each control saves only its own field.
 */
export function IssueDetailFields({
  issue,
  canEdit,
}: {
  issue: Issue;
  canEdit: boolean;
}) {
  const patch = useIssuePatch(issue);
  const disabled = !canEdit;

  return (
    <div className="-mx-2 flex flex-wrap items-center gap-0.5">
      <IssueStatusSelect
        value={issue.status}
        disabled={disabled}
        className={inline}
        onValueChange={(status) => patch({ status })}
      />
      <IssuePrioritySelect
        value={issue.priority}
        disabled={disabled}
        className={inline}
        onValueChange={(priority) => patch({ priority })}
      />
      <IssueAssigneeSelect
        roomId={issue.roomId}
        value={issue.assigneeId}
        disabled={disabled}
        className={inline}
        onValueChange={(assigneeId) => patch({ assigneeId })}
      />
      {isIssueOverdue(issue) && (
        <IssueDueDatePicker
          value={issue.dueDate}
          disabled={disabled}
          aria-label="Due date, overdue"
          className={cn(inline, 'text-destructive')}
          onValueChange={(dueDate) => patch({ dueDate })}
        />
      )}
      <IssueDetailFieldsPopover issue={issue} canEdit={canEdit} />
    </div>
  );
}
