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
import { IconUserCircle } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { UserAvatar } from '@/components/user-avatar';
import { roomMembersQuery } from '@/services/rooms/queries';

import { issueFieldTrigger } from './issue-field-trigger';

const UNASSIGNED = '';

export function IssueAssigneeSelect({
  roomId,
  value,
  onValueChange,
  disabled,
  'aria-label': label = 'Assignee',
}: {
  roomId: string;
  value: string | null;
  onValueChange: (userId: string | null) => void;
  disabled?: boolean;
  'aria-label'?: string;
}) {
  const { data: members = [] } = useQuery(roomMembersQuery(roomId));
  const [query, setQuery] = useState('');
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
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
      onOpenChange={(open) => open && setQuery('')}
      onOpenChangeComplete={(open) => !open && trigger?.focus()}
      onValueChange={(next) =>
        onValueChange(typeof next === 'string' && next ? next : null)
      }
    >
      <ComboboxTrigger
        ref={setTrigger}
        render={issueFieldTrigger}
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
      <ComboboxContent anchor={trigger}>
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
