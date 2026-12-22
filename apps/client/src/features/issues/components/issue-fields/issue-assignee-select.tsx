'use client';

import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
  ComboboxValue,
} from '@conduit/ui/components/combobox';
import { cn } from '@conduit/ui/lib/utils';
import { IconUserCircle } from '@tabler/icons-react';
import { useState } from 'react';

import { UserAvatar } from '@/components/user-avatar';

import { useIssueMembers } from '../../hooks/use-issue-member';
import {
  issueFieldTrigger,
  useComboboxTriggerFocus,
} from './issue-field-trigger';

const UNASSIGNED = '';

export function IssueAssigneeSelect({
  roomId,
  value,
  onValueChange,
  disabled,
  className,
  'aria-label': label = 'Assignee',
}: {
  roomId: string;
  value: string | null;
  onValueChange: (userId: string | null) => void;
  disabled?: boolean;
  /** Merged into the trigger, such as a compact inline size. */
  className?: string;
  'aria-label'?: string;
}) {
  const members = useIssueMembers(roomId) ?? [];
  const [query, setQuery] = useState('');
  const { trigger, setTrigger, onOpenChange } = useComboboxTriggerFocus();
  const nameOf = (id: string) =>
    id === UNASSIGNED
      ? 'Unassigned'
      : (members.find((member) => member.userId === id)?.name ?? 'Unassigned');
  const selected = members.find((member) => member.userId === value);

  return (
    <Combobox
      value={value ?? UNASSIGNED}
      disabled={disabled}
      itemToLabel={nameOf}
      query={query}
      onQueryChange={setQuery}
      onOpenChange={(open, details) => {
        onOpenChange(open, details);
        if (open) setQuery('');
      }}
      onValueChange={(next) =>
        onValueChange(typeof next === 'string' && next ? next : null)
      }
    >
      <ComboboxTrigger
        ref={setTrigger}
        className={cn(issueFieldTrigger, className)}
        aria-label={label}
      >
        {selected ? (
          <UserAvatar
            name={selected.name}
            image={selected.image}
            className="size-5"
          />
        ) : (
          <IconUserCircle data-icon="inline-start" />
        )}
        <span className="flex-1 truncate text-left">
          <ComboboxValue>
            {(state) => state.label || 'Unassigned'}
          </ComboboxValue>
        </span>
      </ComboboxTrigger>
      <ComboboxContent anchor={trigger} className="data-[chips=true]:min-w-52">
        <ComboboxInput
          autoFocus
          showTrigger={false}
          aria-label={`Search ${label.toLowerCase()}`}
          placeholder="Search members"
        />
        <ComboboxEmpty>No members found.</ComboboxEmpty>
        <ComboboxList>
          <ComboboxItem value={UNASSIGNED} label="Unassigned">
            <IconUserCircle />
            Unassigned
          </ComboboxItem>
          {members.map((member) => (
            <ComboboxItem
              key={member.userId}
              value={member.userId}
              label={member.name}
            >
              <UserAvatar
                name={member.name}
                image={member.image}
                className="size-5"
              />
              {member.name}
            </ComboboxItem>
          ))}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
