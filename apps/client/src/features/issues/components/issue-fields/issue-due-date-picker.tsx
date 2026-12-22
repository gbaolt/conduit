'use client';

import { Button } from '@conduit/ui/components/button';
import { Calendar } from '@conduit/ui/components/calendar';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@conduit/ui/components/popover';
import { cn } from '@conduit/ui/lib/utils';
import { IconCalendar, IconChevronDown } from '@tabler/icons-react';
import { useState } from 'react';

import { formatDueDate } from '../../lib/issue-fields';
import {
  issueFieldTrigger,
  type IssueFieldVariant,
} from './issue-field-trigger';

export function IssueDueDatePicker({
  value,
  onValueChange,
  disabled,
  variant = 'field',
  className,
  'aria-label': label = 'Due date',
}: {
  value: string | null;
  onValueChange: (date: string | null) => void;
  disabled?: boolean;
  variant?: IssueFieldVariant;
  /** Merged into the trigger, such as an overdue color. */
  className?: string;
  'aria-label'?: string;
}) {
  const [open, setOpen] = useState(false);
  const unset = variant === 'chip' ? 'No due date' : 'None';

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className={cn(issueFieldTrigger(variant, !value), className)}
        disabled={disabled}
        aria-label={label}
      >
        <IconCalendar data-icon="inline-start" />
        <span className="flex-1 truncate text-left">
          {value ? formatDueDate(value, true) : unset}
        </span>
        <IconChevronDown
          data-icon="inline-end"
          className="text-muted-foreground"
        />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto">
        <Calendar
          mode="single"
          value={value}
          onValueChange={(next) => {
            if (typeof next !== 'string') return;
            onValueChange(next);
            setOpen(false);
          }}
        />
        <div className="bg-muted/50 -mx-2 -mb-2 flex justify-end rounded-b-lg border-t p-2">
          <Button
            variant="outline"
            size="sm"
            disabled={!value}
            onClick={() => {
              onValueChange(null);
              setOpen(false);
            }}
          >
            Clear
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
