import type { Issue } from '@conduit/contract';
import type { ReactNode } from 'react';

import { IssueAssigneeSelect } from '../issue-fields/issue-assignee-select';
import { IssueDueDatePicker } from '../issue-fields/issue-due-date-picker';
import { IssueLabelsSelect } from '../issue-fields/issue-labels-select';
import { IssuePrioritySelect } from '../issue-fields/issue-priority-select';
import { IssueStatusSelect } from '../issue-fields/issue-status-select';
import { useIssuePatch } from './use-issue-patch';

function IssueFieldRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-9 items-center gap-2">
      <span className="text-muted-foreground w-24 shrink-0 text-sm">
        {label}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** The five field controls. Each saves only its own field. */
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
    <div className="flex flex-col gap-1">
      <IssueFieldRow label="Status">
        <IssueStatusSelect
          value={issue.status}
          disabled={disabled}
          onValueChange={(status) => patch({ status })}
        />
      </IssueFieldRow>
      <IssueFieldRow label="Priority">
        <IssuePrioritySelect
          value={issue.priority}
          disabled={disabled}
          onValueChange={(priority) => patch({ priority })}
        />
      </IssueFieldRow>
      <IssueFieldRow label="Assignee">
        <IssueAssigneeSelect
          roomId={issue.roomId}
          value={issue.assigneeId}
          disabled={disabled}
          onValueChange={(assigneeId) => patch({ assigneeId })}
        />
      </IssueFieldRow>
      <IssueFieldRow label="Labels">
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
      </IssueFieldRow>
      <IssueFieldRow label="Due date">
        <IssueDueDatePicker
          value={issue.dueDate}
          disabled={disabled}
          onValueChange={(dueDate) => patch({ dueDate })}
        />
      </IssueFieldRow>
    </div>
  );
}
