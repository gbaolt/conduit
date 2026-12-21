'use client';

import type { IssueLabel, WorkspaceMember } from '@conduit/contract';
import { Button, buttonVariants } from '@conduit/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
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
  IconChevronLeft,
  IconChevronRight,
  IconCircleDot,
  IconFilter,
  IconTag,
  IconUser,
  IconUserCircle,
  IconX,
} from '@tabler/icons-react';
import { type ReactNode, useRef, useState } from 'react';

import { UserAvatar } from '@/components/user-avatar';
import { useMediaQuery } from '@/hooks/use-media-query';

import {
  issuePriorities,
  issuePriorityLabels,
  issueStatuses,
  issueStatusLabels,
} from '../lib/issue-fields';
import {
  ISSUE_DUE_RANGES,
  issueDueRangeLabels,
  type IssueFilterControls,
  type IssueFilterKey,
  UNASSIGNED,
} from '../lib/issue-filters';
import { IssueLabelDot } from './issue-fields/issue-label-dot';
import { IssuePriorityIcon } from './issue-priority-icon';
import { IssueStatusIcon } from './issue-status-icon';

type IssueFilterMember = Pick<WorkspaceMember, 'userId' | 'name' | 'image'>;

const filterNames: Record<IssueFilterKey, string> = {
  status: 'Status',
  assignee: 'Assignee',
  label: 'Label',
  priority: 'Priority',
  due: 'Due date',
};

type FilterOption = { value: string; content: ReactNode };

type FilterSection = {
  key: IssueFilterKey;
  icon: ReactNode;
  label: string;
  value: string | null;
  contentClassName: string;
  emptyLabel?: string;
  options: readonly FilterOption[];
  onPick: (value: string) => void;
};

function buildFilterSections(
  members: readonly IssueFilterMember[],
  labels: readonly IssueLabel[],
  filters: IssueFilterControls
): FilterSection[] {
  const { values, setFilter } = filters;
  return [
    {
      key: 'status',
      icon: <IconCircleDot data-slot="icon" />,
      label: filterNames.status,
      value: values.status,
      contentClassName: 'w-48 max-w-[calc(100vw-1rem)]',
      options: issueStatuses.map((status) => ({
        value: status,
        content: (
          <>
            <IssueStatusIcon status={status} />
            {issueStatusLabels[status]}
          </>
        ),
      })),
      onPick: (next) => {
        const match = issueStatuses.find((status) => status === next);
        if (match) setFilter('status', match);
      },
    },
    {
      key: 'assignee',
      icon: <IconUser data-slot="icon" />,
      label: filterNames.assignee,
      value: values.assignee,
      contentClassName:
        'max-h-80 w-56 max-w-[calc(100vw-1rem)] overflow-y-auto',
      options: [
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
      ],
      onPick: (next) => setFilter('assignee', next),
    },
    {
      key: 'label',
      icon: <IconTag data-slot="icon" />,
      label: filterNames.label,
      value: values.label,
      contentClassName:
        'max-h-80 w-52 max-w-[calc(100vw-1rem)] overflow-y-auto',
      emptyLabel: 'No labels yet',
      options: labels.map((label) => ({
        value: label.id,
        content: (
          <>
            <IssueLabelDot color={label.color} />
            <span className="truncate">{label.name}</span>
          </>
        ),
      })),
      onPick: (next) => setFilter('label', next),
    },
    {
      key: 'priority',
      icon: <IconAntennaBars5 data-slot="icon" />,
      label: filterNames.priority,
      value: values.priority,
      contentClassName: 'w-44 max-w-[calc(100vw-1rem)]',
      options: issuePriorities.map((priority) => ({
        value: priority,
        content: (
          <>
            <IssuePriorityIcon priority={priority} />
            {issuePriorityLabels[priority]}
          </>
        ),
      })),
      onPick: (next) => {
        const match = issuePriorities.find((priority) => priority === next);
        if (match) setFilter('priority', match);
      },
    },
    {
      key: 'due',
      icon: <IconCalendar data-slot="icon" />,
      label: filterNames.due,
      value: values.due,
      contentClassName: 'w-56 max-w-[calc(100vw-1rem)]',
      options: ISSUE_DUE_RANGES.map((range) => ({
        value: range,
        content: issueDueRangeLabels[range],
      })),
      onPick: (next) => {
        const match = ISSUE_DUE_RANGES.find((range) => range === next);
        if (match) setFilter('due', match);
      },
    },
  ];
}

function FilterOptionsList({
  section,
  onPicked,
}: {
  section: FilterSection;
  onPicked?: () => void;
}) {
  if (section.options.length === 0 && section.emptyLabel) {
    return <DropdownMenuItem disabled>{section.emptyLabel}</DropdownMenuItem>;
  }
  return (
    <DropdownMenuRadioGroup
      value={section.value ?? ''}
      onValueChange={(next) => {
        section.onPick(next);
        onPicked?.();
      }}
    >
      {section.options.map((option) => (
        <DropdownMenuRadioItem key={option.value} value={option.value}>
          {option.content}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  );
}

/** The Filter menu. From 40rem each field opens a side submenu. Narrower, a field's options replace the menu in place, so none opens off screen. */
export function IssueFilterMenu({
  members,
  labels,
  filters,
}: {
  members: readonly IssueFilterMember[];
  labels: readonly IssueLabel[];
  filters: IssueFilterControls;
}) {
  const cascading = useMediaQuery('(min-width: 40rem)');
  const [open, setOpen] = useState(false);
  const [submenu, setSubmenu] = useState<IssueFilterKey | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  if (cascading && submenu) setSubmenu(null);
  const sections = buildFilterSections(members, labels, filters);
  const activeSection =
    !cascading && submenu
      ? (sections.find((section) => section.key === submenu) ?? null)
      : null;
  const drillTo = (next: IssueFilterKey | null) => {
    setSubmenu(next);
    requestAnimationFrame(() => {
      contentRef.current
        ?.querySelector<HTMLElement>('[role^="menuitem"]')
        ?.focus();
    });
  };

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSubmenu(null);
      }}
    >
      <DropdownMenuTrigger
        className={buttonVariants({ variant: 'outline', size: 'sm' })}
      >
        <IconFilter data-icon="inline-start" />
        Filter
      </DropdownMenuTrigger>
      <DropdownMenuContent
        ref={contentRef}
        align="start"
        className="w-56 max-w-[calc(100vw-1rem)]"
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft' && activeSection) {
            event.preventDefault();
            drillTo(null);
          }
        }}
      >
        {activeSection ? (
          <>
            <DropdownMenuItem
              closeOnSelect={false}
              onSelect={() => drillTo(null)}
            >
              <IconChevronLeft data-slot="icon" />
              Back
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>{activeSection.label}</DropdownMenuLabel>
              <div className="max-h-72 overflow-y-auto">
                <FilterOptionsList
                  section={activeSection}
                  onPicked={() => {
                    setSubmenu(null);
                    setOpen(false);
                  }}
                />
              </div>
            </DropdownMenuGroup>
          </>
        ) : (
          <>
            {sections.map((section) =>
              cascading ? (
                <DropdownMenuSub key={section.key}>
                  <DropdownMenuSubTrigger>
                    {section.icon}
                    {section.label}
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className={section.contentClassName}>
                    <FilterOptionsList section={section} />
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              ) : (
                <DropdownMenuItem
                  key={section.key}
                  closeOnSelect={false}
                  onSelect={() => drillTo(section.key)}
                >
                  {section.icon}
                  {section.label}
                  <IconChevronRight className="ml-auto" />
                </DropdownMenuItem>
              )
            )}
            {filters.active && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={filters.clear}>
                  <IconX data-slot="icon" />
                  Clear filters
                </DropdownMenuItem>
              </>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The set filters as removable chips, with Clear filters. Nothing while no filter is set. */
export function IssueFilterChips({
  members,
  labels,
  filters,
}: {
  members: readonly IssueFilterMember[] | undefined;
  labels: readonly IssueLabel[];
  filters: IssueFilterControls;
}) {
  const { values, setFilter } = filters;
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
