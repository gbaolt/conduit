'use client';

import type { Issue } from '@conduit/contract';
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '@conduit/ui/components/command';
import {
  Popover,
  PopoverContent,
  PopoverTitle,
} from '@conduit/ui/components/popover';
import { cn } from '@conduit/ui/lib/utils';
import { IconCheck, IconUserCircle } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { type KeyboardEvent, type ReactNode, useEffect } from 'react';

import { UserAvatar } from '@/components/user-avatar';
import { flattenIssues, roomIssuesQuery } from '@/services/issues/queries';

import { useIssueAccess } from '../../hooks/use-issue-access';
import { useIssueMembers } from '../../hooks/use-issue-member';
import type { IssueField, IssuePatch } from '../../lib/issue-commands';
import {
  issuePriorities,
  issuePriorityLabels,
  issueStatuses,
  issueStatusLabels,
} from '../../lib/issue-fields';
import { IssueLabelDot, labelKey } from '../issue-fields/issue-label-dot';
import { IssuePriorityIcon } from '../issue-priority-icon';
import { IssueStatusIcon } from '../issue-status-icon';

type Option = {
  value: string;
  label: string;
  icon: ReactNode;
  checked: boolean;
  patch: IssuePatch;
};

const titles: Record<IssueField, string> = {
  status: 'Change status',
  priority: 'Change priority',
  assignee: 'Change assignee',
  labels: 'Change labels',
};

function useLabelOptions(issue: Issue, enabled: boolean): Option[] {
  const { data } = useInfiniteQuery({
    ...roomIssuesQuery(issue.roomId),
    enabled,
  });
  const known = new Map<string, { name: string; color: string }>();
  for (const each of [
    ...issue.labels,
    ...flattenIssues(data).flatMap((i) => i.labels),
  ])
    if (!known.has(labelKey(each.name))) known.set(labelKey(each.name), each);
  const current = issue.labels.map(({ name, color }) => ({ name, color }));
  return [...known].map(([key, label]) => {
    const checked = current.some((each) => labelKey(each.name) === key);
    return {
      value: key,
      label: label.name,
      icon: <IssueLabelDot color={label.color} />,
      checked,
      patch: {
        labels: checked
          ? current.filter((each) => labelKey(each.name) !== key)
          : [...current, { name: label.name, color: label.color }],
      },
    };
  });
}

function useOptions(issue: Issue, field: IssueField): Option[] {
  const members = useIssueMembers(issue.roomId) ?? [];
  const labels = useLabelOptions(issue, field === 'labels');
  if (field === 'status')
    return issueStatuses.map((status) => ({
      value: status,
      label: issueStatusLabels[status],
      icon: <IssueStatusIcon status={status} />,
      checked: issue.status === status,
      patch: { status },
    }));
  if (field === 'priority')
    return issuePriorities.map((priority) => ({
      value: priority,
      label: issuePriorityLabels[priority],
      icon: <IssuePriorityIcon priority={priority} />,
      checked: issue.priority === priority,
      patch: { priority },
    }));
  if (field === 'labels') return labels;
  return [
    {
      value: '',
      label: 'Unassigned',
      icon: <IconUserCircle />,
      checked: issue.assigneeId === null,
      patch: { assigneeId: null },
    },
    ...members.map((member) => ({
      value: member.userId,
      label: member.name,
      icon: (
        <UserAvatar
          name={member.name}
          image={member.image}
          className="size-5"
        />
      ),
      checked: issue.assigneeId === member.userId,
      patch: { assigneeId: member.userId },
    })),
  ];
}

/** Status and priority pick by number, as the menu shows; the search field has no use for digits there. */
const numbered = (field: IssueField) =>
  field === 'status' || field === 'priority';

/**
 * The picker S, P, A or L opens beside the focused issue. Status, priority and assignee close on a choice;
 * labels toggle and stay open. Access is read for this issue only, so a list of many issues makes no extra requests.
 */
export function IssueCommandMenu({
  issue,
  field,
  canEdit,
  anchor,
  onSave,
  onClose,
}: {
  issue: Issue;
  field: IssueField;
  /** Omit to read the viewer's access to this issue's channel. */
  canEdit?: boolean;
  /** A selector for the issue's element, read again on every check so a moved row still anchors it. */
  anchor: string;
  onSave: (issue: Issue, patch: IssuePatch) => void;
  onClose: () => void;
}) {
  const access = useIssueAccess(issue.roomId);
  const allowed = canEdit ?? (access.room ? access.canEdit : undefined);
  const options = useOptions(issue, field);

  useEffect(() => {
    if (allowed === false) onClose();
  }, [allowed, onClose]);

  if (!allowed) return null;

  const choose = (option: Option) => {
    onSave(issue, option.patch);
    if (field !== 'labels') onClose();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!numbered(field) || event.ctrlKey || event.metaKey || event.altKey)
      return;
    const option = /^[1-9]$/.test(event.key)
      ? options[Number(event.key) - 1]
      : undefined;
    if (!option) return;
    event.preventDefault();
    choose(option);
  };

  return (
    <Popover open onOpenChange={(open) => !open && onClose()}>
      <PopoverContent
        anchor={anchor}
        finalFocus={anchor}
        align="start"
        className="w-64 gap-0 p-0"
      >
        <PopoverTitle className="sr-only">
          {titles[field]} for {issue.key}
        </PopoverTitle>
        <Command onKeyDown={onKeyDown}>
          <CommandInput
            autoFocus
            aria-label={`${titles[field]} for ${issue.key}`}
            placeholder={`${titles[field]}…`}
          />
          <CommandEmpty>No matches.</CommandEmpty>
          <CommandList>
            {options.map((option, index) => (
              <CommandItem
                key={option.value}
                value={option.value || 'unassigned'}
                keywords={[option.label]}
                data-checked={option.checked}
                onSelect={() => choose(option)}
              >
                {option.icon}
                {option.label}
                {numbered(field) && (
                  <span className="ml-auto flex items-center gap-1.5">
                    <IconCheck
                      aria-hidden
                      className={cn('size-4', !option.checked && 'invisible')}
                    />
                    <CommandShortcut className="ml-0">
                      {index + 1}
                    </CommandShortcut>
                  </span>
                )}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
