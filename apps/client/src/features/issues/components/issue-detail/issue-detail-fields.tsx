import type { Issue } from '@conduit/contract';

import { useIssuePatch } from '../../hooks/use-issue-patch';
import { isIssueOverdue } from '../../lib/issue-fields';
import { IssueAssigneeSelect } from '../issue-fields/issue-assignee-select';
import { IssueDueDatePicker } from '../issue-fields/issue-due-date-picker';
import { IssueLabelsSelect } from '../issue-fields/issue-labels-select';
import { IssuePrioritySelect } from '../issue-fields/issue-priority-select';
import { IssueStatusSelect } from '../issue-fields/issue-status-select';

const row = 'flex flex-wrap gap-1.5 pointer-coarse:gap-2.5';

/**
 * Every field as a chip, each in a fixed place on two rows, so setting one never moves another. Each control
 * saves only its own field.
 */
export function IssueDetailFields({ issue }: { issue: Issue }) {
  const patch = useIssuePatch(issue);
  const overdue = isIssueOverdue(issue);

  return (
    <div className="flex flex-col gap-1.5 px-2 py-1 pointer-coarse:gap-2.5">
      <div className={row}>
        <IssueStatusSelect
          variant="chip"
          value={issue.status}
          onValueChange={(status) => patch({ status })}
        />
        <IssuePrioritySelect
          variant="chip"
          value={issue.priority}
          onValueChange={(priority) => patch({ priority })}
        />
        <IssueAssigneeSelect
          variant="chip"
          roomId={issue.roomId}
          value={issue.assigneeId}
          onValueChange={(assigneeId) => patch({ assigneeId })}
        />
      </div>
      <div className={row}>
        <IssueDueDatePicker
          variant="chip"
          value={issue.dueDate}
          aria-label={overdue ? 'Due date, overdue' : undefined}
          className={
            overdue
              ? 'border-destructive/40 text-destructive hover:text-destructive aria-expanded:text-destructive shrink-0'
              : 'shrink-0'
          }
          onValueChange={(dueDate) => patch({ dueDate })}
        />
        <IssueLabelsSelect
          variant="chip"
          roomId={issue.roomId}
          value={issue.labels}
          onValueChange={(labels) =>
            patch({
              labels: labels.map(({ name, color }) => ({ name, color })),
            })
          }
        />
      </div>
    </div>
  );
}
