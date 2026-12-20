'use client';

import { Button, buttonVariants } from '@conduit/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@conduit/ui/components/dropdown-menu';
import {
  IconAntennaBars5,
  IconCalendar,
  IconCircleDot,
  IconFilter,
  IconTag,
  IconUser,
  IconUserCircle,
  IconX,
} from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { UserAvatar } from '@/components/user-avatar';
import { flattenIssues, roomIssuesQuery } from '@/services/issues/queries';

import {
  issuePriorities,
  issuePriorityLabels,
  issueStatuses,
  issueStatusLabels,
} from '../../lib/issue-fields';
import { IssueLabelDot } from '../issue-fields/issue-label-dot';
import { IssuePriorityIcon } from '../issue-priority-icon';
import { IssueStatusIcon } from '../issue-status-icon';
import {
  ISSUE_DUE_RANGES,
  issueDueRangeLabels,
  type IssueFilterKey,
  type IssueFilters,
  UNASSIGNED,
} from './use-issue-filters';
import { useIssueMembers } from './use-issue-member';

const filterNames: Record<IssueFilterKey, string> = {
  status: 'Status',
  assignee: 'Assignee',
  label: 'Label',
  priority: 'Priority',
  due: 'Due date',
};

/** The channel's labels with ids, from the unfiltered list so a filter never hides the other choices. */
function useRoomLabels(roomId: string) {
  const { data } = useInfiniteQuery(roomIssuesQuery(roomId));
  const labels = new Map<string, { id: string; name: string; color: string }>();
  for (const issue of flattenIssues(data))
    for (const label of issue.labels)
      if (!labels.has(label.id)) labels.set(label.id, label);
  return [...labels.values()].sort((a, b) => a.name.localeCompare(b.name));
}

type FilterSubmenuOption<T extends string> = {
  value: T;
  content: ReactNode;
};

function IssuesTabFilterSubmenu<T extends string>({
  icon,
  label,
  value,
  options,
  onPick,
  contentClassName,
  emptyLabel,
}: {
  icon: ReactNode;
  label: string;
  value: T | null;
  options: readonly FilterSubmenuOption<T>[];
  onPick: (value: T) => void;
  contentClassName?: string;
  emptyLabel?: string;
}) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        {icon}
        {label}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className={contentClassName}>
        {options.length === 0 && emptyLabel ? (
          <DropdownMenuItem disabled>{emptyLabel}</DropdownMenuItem>
        ) : (
          <DropdownMenuRadioGroup
            value={value ?? ''}
            onValueChange={(next) => {
              const match = options.find((option) => option.value === next);
              if (match) onPick(match.value);
            }}
          >
            {options.map((option) => (
              <DropdownMenuRadioItem key={option.value} value={option.value}>
                {option.content}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        )}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

/** Filter, with one submenu per field. Each submenu picks one value. */
export function IssuesTabFilterMenu({
  roomId,
  filters,
}: {
  roomId: string;
  filters: IssueFilters;
}) {
  const { values, setFilter } = filters;
  const members = useIssueMembers(roomId) ?? [];
  const labels = useRoomLabels(roomId);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={buttonVariants({ variant: 'ghost', size: 'sm' })}
      >
        <IconFilter data-icon="inline-start" />
        Filter
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-52">
        <IssuesTabFilterSubmenu
          icon={<IconCircleDot data-slot="icon" />}
          label="Status"
          value={values.status}
          contentClassName="w-48"
          options={issueStatuses.map((status) => ({
            value: status,
            content: (
              <>
                <IssueStatusIcon status={status} />
                {issueStatusLabels[status]}
              </>
            ),
          }))}
          onPick={(status) => setFilter('status', status)}
        />
        <IssuesTabFilterSubmenu
          icon={<IconUser data-slot="icon" />}
          label="Assignee"
          value={values.assignee}
          contentClassName="max-h-80 w-56 overflow-y-auto"
          options={[
            ...members.map((member) => ({
              value: member.userId,
              content: (
                <>
                  <UserAvatar
                    name={member.name}
                    image={member.image}
                    className="size-5"
                  />
                  <span className="truncate">{member.name}</span>
                </>
              ),
            })),
            {
              value: UNASSIGNED,
              content: (
                <>
                  <IconUserCircle />
                  Unassigned
                </>
              ),
            },
          ]}
          onPick={(assignee) => setFilter('assignee', assignee)}
        />
        <IssuesTabFilterSubmenu
          icon={<IconTag data-slot="icon" />}
          label="Label"
          value={values.label}
          contentClassName="max-h-80 w-52 overflow-y-auto"
          emptyLabel="No labels yet"
          options={labels.map((label) => ({
            value: label.id,
            content: (
              <>
                <IssueLabelDot color={label.color} />
                <span className="truncate">{label.name}</span>
              </>
            ),
          }))}
          onPick={(label) => setFilter('label', label)}
        />
        <IssuesTabFilterSubmenu
          icon={<IconAntennaBars5 data-slot="icon" />}
          label="Priority"
          value={values.priority}
          contentClassName="w-44"
          options={issuePriorities.map((priority) => ({
            value: priority,
            content: (
              <>
                <IssuePriorityIcon priority={priority} />
                {issuePriorityLabels[priority]}
              </>
            ),
          }))}
          onPick={(priority) => setFilter('priority', priority)}
        />
        <IssuesTabFilterSubmenu
          icon={<IconCalendar data-slot="icon" />}
          label="Due date"
          value={values.due}
          contentClassName="w-56"
          options={ISSUE_DUE_RANGES.map((range) => ({
            value: range,
            content: issueDueRangeLabels[range],
          }))}
          onPick={(due) => setFilter('due', due)}
        />
        {filters.active && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={filters.clear}>
              <IconX data-slot="icon" />
              Clear filters
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The set filters as removable chips, with Clear filters. Nothing while no filter is set. */
export function IssuesTabFilterChips({
  roomId,
  filters,
}: {
  roomId: string;
  filters: IssueFilters;
}) {
  const { values, setFilter } = filters;
  const members = useIssueMembers(roomId);
  const labels = useRoomLabels(roomId);
  if (!filters.active) return null;

  const valueLabels: Record<IssueFilterKey, string | null> = {
    status: values.status && issueStatusLabels[values.status],
    assignee:
      values.assignee &&
      (values.assignee === UNASSIGNED
        ? 'Unassigned'
        : (members?.find((member) => member.userId === values.assignee)?.name ??
          'Unknown member')),
    label:
      values.label &&
      (labels.find((label) => label.id === values.label)?.name ??
        'Unknown label'),
    priority: values.priority && issuePriorityLabels[values.priority],
    due: values.due && issueDueRangeLabels[values.due],
  };
  const set = (Object.keys(filterNames) as IssueFilterKey[]).filter(
    (key) => values[key] !== null
  );

  return (
    <div
      role="group"
      aria-label="Active filters"
      className="flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2 sm:px-6"
    >
      {set.map((key) => (
        <Button
          key={key}
          variant="secondary"
          size="xs"
          aria-label={`Remove ${filterNames[key]} filter: ${valueLabels[key]}`}
          onClick={() => setFilter(key, null)}
          className="max-w-full min-w-0 shrink"
        >
          <span className="text-muted-foreground">{filterNames[key]}:</span>
          <span className="truncate">{valueLabels[key]}</span>
          <IconX data-icon="inline-end" />
        </Button>
      ))}
      <Button variant="ghost" size="xs" onClick={filters.clear}>
        Clear filters
      </Button>
    </div>
  );
}
