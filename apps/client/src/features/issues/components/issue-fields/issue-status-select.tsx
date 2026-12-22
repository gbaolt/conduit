'use client';

import { type IssueStatus, IssueStatusSchema } from '@conduit/contract';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@conduit/ui/components/select';

import { issueStatuses, issueStatusLabels } from '../../lib/issue-fields';
import { IssueStatusIcon } from '../issue-status-icon';
import {
  type IssueFieldVariant,
  issueSelectTrigger,
} from './issue-field-trigger';

export function IssueStatusSelect({
  value,
  onValueChange,
  disabled,
  variant = 'field',
  'aria-label': label = 'Status',
}: {
  value: IssueStatus;
  onValueChange: (value: IssueStatus) => void;
  disabled?: boolean;
  variant?: IssueFieldVariant;
  'aria-label'?: string;
}) {
  return (
    <Select
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        const parsed = IssueStatusSchema.safeParse(next);
        if (parsed.success) onValueChange(parsed.data);
      }}
    >
      <SelectTrigger aria-label={label} className={issueSelectTrigger(variant)}>
        <IssueStatusIcon status={value} />
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {issueStatuses.map((status) => (
          <SelectItem
            key={status}
            value={status}
            label={issueStatusLabels[status]}
          >
            <IssueStatusIcon status={status} />
            {issueStatusLabels[status]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
