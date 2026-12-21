'use client';

import type { Issue } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@conduit/ui/components/dialog';

import { useIssueMember } from '../../hooks/use-issue-member';
import type { IssueConflict } from '../../hooks/use-issue-move';
import {
  type IssueField,
  type IssuePatch,
  patchField,
} from '../../lib/issue-commands';
import { issuePriorityLabels, issueStatusLabels } from '../../lib/issue-fields';
import { IssueLabelDot } from '../issue-fields/issue-label-dot';
import { IssuePriorityIcon } from '../issue-priority-icon';
import { IssueStatusIcon } from '../issue-status-icon';

type FieldValues = Pick<
  Issue,
  'roomId' | 'status' | 'priority' | 'assigneeId'
> & {
  labels: { name: string; color: string }[];
};

const fieldNames: Record<IssueField, string> = {
  status: 'status',
  priority: 'priority',
  assignee: 'assignee',
  labels: 'labels',
};

function IssueFieldValue({
  values,
  field,
}: {
  values: FieldValues;
  field: IssueField;
}) {
  const member = useIssueMember(values.roomId, values.assigneeId);
  if (field === 'status')
    return (
      <span className="flex items-center gap-2">
        <IssueStatusIcon status={values.status} />
        {issueStatusLabels[values.status]}
      </span>
    );
  if (field === 'priority')
    return (
      <span className="flex items-center gap-2">
        <IssuePriorityIcon priority={values.priority} />
        {issuePriorityLabels[values.priority]}
      </span>
    );
  if (field === 'assignee')
    return (
      <span>
        {values.assigneeId ? (member?.name ?? 'A member') : 'Unassigned'}
      </span>
    );
  if (values.labels.length === 0) return <span>None</span>;
  return (
    <span className="flex flex-wrap items-center gap-2">
      {values.labels.map((label) => (
        <span key={label.name} className="flex items-center gap-1">
          <IssueLabelDot color={label.color} />
          {label.name}
        </span>
      ))}
    </span>
  );
}

function ConflictRow({
  label,
  values,
  field,
}: {
  label: string;
  values: FieldValues;
  field: IssueField;
}) {
  return (
    <div className="flex items-center gap-4">
      <span className="text-muted-foreground w-28 shrink-0">{label}</span>
      <IssueFieldValue values={values} field={field} />
    </div>
  );
}

function keepLabel(current: Issue, field: IssueField) {
  if (field === 'status') return `Keep ${issueStatusLabels[current.status]}`;
  if (field === 'priority')
    return `Keep ${issuePriorityLabels[current.priority]}`;
  return 'Keep current';
}

const withPatch = (current: Issue, patch: IssuePatch): FieldValues => ({
  roomId: current.roomId,
  status: patch.status ?? current.status,
  priority: patch.priority ?? current.priority,
  assigneeId:
    patch.assigneeId === undefined ? current.assigneeId : patch.assigneeId,
  labels: patch.labels ?? current.labels,
});

function ConflictContent({
  conflict,
  canRetry,
  onRetry,
  onDismiss,
  onReview,
}: {
  conflict: IssueConflict;
  canRetry: boolean;
  onRetry: () => void;
  onDismiss: () => void;
  onReview: () => void;
}) {
  const { current, patch } = conflict;
  const field = patchField(patch) ?? 'status';
  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{current.key} changed while you were editing</DialogTitle>
        <DialogDescription>
          Someone changed this issue before your {fieldNames[field]} change was
          saved.
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-3">
        <ConflictRow
          label={`Current ${fieldNames[field]}`}
          values={current}
          field={field}
        />
        <ConflictRow
          label="Your change"
          values={withPatch(current, patch)}
          field={field}
        />
      </div>
      <p className="text-muted-foreground border-t pt-3 text-xs">
        No changes were applied.
      </p>
      <DialogFooter>
        <Button variant="outline" onClick={onReview}>
          Review issue
        </Button>
        <Button variant="outline" onClick={onDismiss}>
          {keepLabel(current, field)}
        </Button>
        {canRetry && <Button onClick={onRetry}>Apply my change</Button>}
      </DialogFooter>
    </DialogContent>
  );
}

/** A save lost to someone else's change. Shows the winning value; only "Apply my change" sends it again. */
export function IssueConflictDialog({
  conflict,
  canRetry,
  onRetry,
  onDismiss,
  onReview,
}: {
  conflict: IssueConflict | null;
  canRetry: boolean;
  onRetry: () => void;
  onDismiss: () => void;
  onReview: (key: string) => void;
}) {
  return (
    <Dialog open={!!conflict} onOpenChange={(open) => !open && onDismiss()}>
      {conflict && (
        <ConflictContent
          conflict={conflict}
          canRetry={canRetry}
          onRetry={onRetry}
          onDismiss={onDismiss}
          onReview={() => {
            onDismiss();
            onReview(conflict.current.key);
          }}
        />
      )}
    </Dialog>
  );
}
