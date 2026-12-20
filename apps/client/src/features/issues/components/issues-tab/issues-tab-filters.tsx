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
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <IconCircleDot data-slot="icon" />
            Status
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-48">
            <DropdownMenuRadioGroup
              value={values.status ?? ''}
              onValueChange={(next) => {
                const status = issueStatuses.find((each) => each === next);
                if (status) setFilter('status', status);
              }}
            >
              {issueStatuses.map((status) => (
                <DropdownMenuRadioItem key={status} value={status}>
                  <IssueStatusIcon status={status} />
                  {issueStatusLabels[status]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <IconUser data-slot="icon" />
            Assignee
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-80 w-56 overflow-y-auto">
            <DropdownMenuRadioGroup
              value={values.assignee ?? ''}
              onValueChange={(next) => {
                if (typeof next === 'string' && next)
                  setFilter('assignee', next);
              }}
            >
              {members.map((member) => (
                <DropdownMenuRadioItem
                  key={member.userId}
                  value={member.userId}
                >
                  <UserAvatar
                    name={member.name}
                    image={member.image}
                    className="size-5"
                  />
                  <span className="truncate">{member.name}</span>
                </DropdownMenuRadioItem>
              ))}
              <DropdownMenuRadioItem value={UNASSIGNED}>
                <IconUserCircle />
                Unassigned
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <IconTag data-slot="icon" />
            Label
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-80 w-52 overflow-y-auto">
            {labels.length === 0 ? (
              <DropdownMenuItem disabled>No labels yet</DropdownMenuItem>
            ) : (
              <DropdownMenuRadioGroup
                value={values.label ?? ''}
                onValueChange={(next) => {
                  if (typeof next === 'string' && next)
                    setFilter('label', next);
                }}
              >
                {labels.map((label) => (
                  <DropdownMenuRadioItem key={label.id} value={label.id}>
                    <IssueLabelDot color={label.color} />
                    <span className="truncate">{label.name}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            )}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <IconAntennaBars5 data-slot="icon" />
            Priority
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-44">
            <DropdownMenuRadioGroup
              value={values.priority ?? ''}
              onValueChange={(next) => {
                const priority = issuePriorities.find((each) => each === next);
                if (priority) setFilter('priority', priority);
              }}
            >
              {issuePriorities.map((priority) => (
                <DropdownMenuRadioItem key={priority} value={priority}>
                  <IssuePriorityIcon priority={priority} />
                  {issuePriorityLabels[priority]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <IconCalendar data-slot="icon" />
            Due date
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-56">
            <DropdownMenuRadioGroup
              value={values.due ?? ''}
              onValueChange={(next) => {
                const due = ISSUE_DUE_RANGES.find((each) => each === next);
                if (due) setFilter('due', due);
              }}
            >
              {ISSUE_DUE_RANGES.map((range) => (
                <DropdownMenuRadioItem key={range} value={range}>
                  {issueDueRangeLabels[range]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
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
