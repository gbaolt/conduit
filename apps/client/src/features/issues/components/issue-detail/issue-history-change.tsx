import { IssueStatusSchema } from '@conduit/contract';

import {
  formatDueDate,
  issuePriorityLabels,
  issueStatusLabels,
} from '../../lib/issue-fields';
import { IssueStatusIcon } from '../issue-status-icon';
import { useIssueMember } from '../issues-tab/use-issue-member';

const fieldNames: Record<string, string> = {
  title: 'Title',
  description: 'Description',
  status: 'Status',
  priority: 'Priority',
  assigneeId: 'Assignee',
  dueDate: 'Due date',
  labels: 'Labels',
};

function AssigneeName({ roomId, value }: { roomId: string; value: unknown }) {
  const id = typeof value === 'string' ? value : null;
  const member = useIssueMember(roomId, id);
  return <>{id ? (member?.name ?? 'Former member') : 'Unassigned'}</>;
}

function HistoryValue({
  roomId,
  field,
  value,
}: {
  roomId: string;
  field: string;
  value: unknown;
}) {
  const status = IssueStatusSchema.safeParse(value);
  if (field === 'status' && status.success) {
    return (
      <span className="inline-flex items-center gap-1">
        <IssueStatusIcon status={status.data} className="size-3.5" />
        {issueStatusLabels[status.data]}
      </span>
    );
  }
  if (field === 'assigneeId') {
    return <AssigneeName roomId={roomId} value={value} />;
  }
  if (field === 'priority') {
    const label =
      issuePriorityLabels[value as keyof typeof issuePriorityLabels];
    return <>{label ?? 'No priority'}</>;
  }
  if (field === 'dueDate') {
    return <>{typeof value === 'string' ? formatDueDate(value) : 'No date'}</>;
  }
  if (field === 'labels') {
    const names = Array.isArray(value)
      ? value.map((label: { name: string }) => label.name)
      : [];
    return <>{names.length ? names.join(', ') : 'No labels'}</>;
  }
  return <>{typeof value === 'string' && value ? value : 'Empty'}</>;
}

/** One changed field as "old → new". A description is not quoted, since it would fill the history. */
export function IssueHistoryChange({
  roomId,
  field,
  before,
  after,
}: {
  roomId: string;
  field: string;
  before: unknown;
  after: unknown;
}) {
  const name = fieldNames[field];
  if (!name) return null;
  if (field === 'description') return <li>Edited the description</li>;

  return (
    <li className="flex flex-wrap items-center gap-1">
      <span className="text-muted-foreground">{name}</span>
      <HistoryValue roomId={roomId} field={field} value={before} />
      <span className="text-muted-foreground">→</span>
      <HistoryValue roomId={roomId} field={field} value={after} />
    </li>
  );
}
