'use client';

import { type IssuePriority, IssuePrioritySchema } from '@conduit/contract';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@conduit/ui/components/select';
import { cn } from '@conduit/ui/lib/utils';

import { issuePriorities, issuePriorityLabels } from '../../lib/issue-fields';
import { IssuePriorityIcon } from '../issue-priority-icon';
import { issueSelectTriggerClass } from './issue-field-trigger';

export function IssuePrioritySelect({
  value,
  onValueChange,
  disabled,
  className,
  'aria-label': label = 'Priority',
}: {
  value: IssuePriority;
  onValueChange: (value: IssuePriority) => void;
  disabled?: boolean;
  /** Merged into the trigger, such as a compact inline size. */
  className?: string;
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
        className={cn(issueSelectTriggerClass, className)}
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
