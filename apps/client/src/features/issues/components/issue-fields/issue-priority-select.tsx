'use client';

import { type IssuePriority, IssuePrioritySchema } from '@conduit/contract';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@conduit/ui/components/select';

import { issuePriorities, issuePriorityLabels } from '../../lib/issue-fields';
import { IssuePriorityIcon } from '../issue-priority-icon';
import {
  type IssueFieldVariant,
  issueSelectTrigger,
} from './issue-field-trigger';

export function IssuePrioritySelect({
  value,
  onValueChange,
  disabled,
  variant = 'field',
  'aria-label': label = 'Priority',
}: {
  value: IssuePriority;
  onValueChange: (value: IssuePriority) => void;
  disabled?: boolean;
  variant?: IssueFieldVariant;
  'aria-label'?: string;
}) {
  return (
    <Select
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        const parsed = IssuePrioritySchema.safeParse(next);
        if (parsed.success) onValueChange(parsed.data);
      }}
    >
      <SelectTrigger
        aria-label={label}
        className={issueSelectTrigger(variant, value === 'NONE')}
      >
        <IssuePriorityIcon priority={value} />
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {issuePriorities.map((priority) => (
          <SelectItem
            key={priority}
            value={priority}
            label={issuePriorityLabels[priority]}
          >
            <IssuePriorityIcon priority={priority} />
            {issuePriorityLabels[priority]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
