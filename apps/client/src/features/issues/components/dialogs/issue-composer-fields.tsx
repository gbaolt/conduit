'use client';

import type { IssueFields } from '@conduit/contract';
import { FieldTitle } from '@conduit/ui/components/field';
import { Separator } from '@conduit/ui/components/separator';
import type { ReactNode } from 'react';

import { IssueAssigneeSelect } from '../issue-fields/issue-assignee-select';
import { IssueDueDatePicker } from '../issue-fields/issue-due-date-picker';
import { IssueLabelsSelect } from '../issue-fields/issue-labels-select';
import { IssuePrioritySelect } from '../issue-fields/issue-priority-select';
import { IssueStatusSelect } from '../issue-fields/issue-status-select';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <FieldTitle className="text-muted-foreground font-normal">
        {label}
      </FieldTitle>
      {children}
    </>
  );
}

/** The divider and the label and control rows under the title and description. */
export function IssueComposerFields({
  roomId,
  fields,
  onChange,
  disabled,
}: {
  roomId: string;
  fields: IssueFields;
  onChange: (patch: Partial<IssueFields>) => void;
  disabled: boolean;
}) {
  return (
    <>
      <Separator />
      <div className="grid grid-cols-[6rem_1fr] items-center gap-x-2 gap-y-1">
        <Row label="Status">
          <IssueStatusSelect
            value={fields.status}
            disabled={disabled}
            onValueChange={(status) => onChange({ status })}
          />
        </Row>
        <Row label="Priority">
          <IssuePrioritySelect
            value={fields.priority}
            disabled={disabled}
            onValueChange={(priority) => onChange({ priority })}
          />
        </Row>
        <Row label="Assignee">
          <IssueAssigneeSelect
            roomId={roomId}
            value={fields.assigneeId}
            disabled={disabled}
            onValueChange={(assigneeId) => onChange({ assigneeId })}
          />
        </Row>
        <Row label="Labels">
          <IssueLabelsSelect
            roomId={roomId}
            value={fields.labels}
            disabled={disabled}
            onValueChange={(labels) => onChange({ labels })}
          />
        </Row>
        <Row label="Due date">
          <IssueDueDatePicker
            value={fields.dueDate}
            disabled={disabled}
            onValueChange={(dueDate) => onChange({ dueDate })}
          />
        </Row>
      </div>
    </>
  );
}
