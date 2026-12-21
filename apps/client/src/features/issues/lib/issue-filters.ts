import type { IssueLabel, ListIssuesInput } from '@conduit/contract';
import { parseAsString, parseAsStringLiteral } from 'nuqs';

import { issuePriorities, issueStatuses, toDueDate } from './issue-fields';

export const ISSUE_DUE_RANGES = ['overdue', 'today', 'week', 'month'] as const;
export type IssueDueRange = (typeof ISSUE_DUE_RANGES)[number];

export const issueDueRangeLabels: Record<IssueDueRange, string> = {
  overdue: 'Overdue',
  today: 'Due today',
  week: 'Due in the next 7 days',
  month: 'Due in the next 30 days',
};

/** The `assignee` value that asks for issues with no assignee. A user id never equals it. */
export const UNASSIGNED = 'none';

/** The filters' URL params, shared by the channel Issues tab and the workspace Issues page. */
export const issueFilterParams = {
  status: parseAsStringLiteral(issueStatuses),
  priority: parseAsStringLiteral(issuePriorities),
  assignee: parseAsString,
  label: parseAsString,
  due: parseAsStringLiteral(ISSUE_DUE_RANGES),
};

const ISSUE_FILTER_KEYS = [
  'status',
  'priority',
  'assignee',
  'label',
  'due',
] as const;
export type IssueFilterKey = (typeof ISSUE_FILTER_KEYS)[number];

export type IssueFilterValues = {
  status: (typeof issueStatuses)[number] | null;
  priority: (typeof issuePriorities)[number] | null;
  assignee: string | null;
  label: string | null;
  due: IssueDueRange | null;
};

/** What the Filter menu and the filter chips read and change. */
export type IssueFilterControls = {
  values: IssueFilterValues;
  active: boolean;
  setFilter: <K extends IssueFilterKey>(
    key: K,
    value: IssueFilterValues[K]
  ) => void;
  clear: () => void;
};

const noFilters = Object.fromEntries(
  ISSUE_FILTER_KEYS.map((key) => [key, null])
) as Record<IssueFilterKey, null>;

/** The controls over filter values held in the URL. `setParams` is the page's `useQueryStates` setter. */
export function issueFilterControls(
  values: IssueFilterValues,
  setParams: (patch: Partial<IssueFilterValues>) => unknown
): IssueFilterControls {
  return {
    values,
    active: ISSUE_FILTER_KEYS.some((key) => values[key] !== null),
    setFilter: (key, value) => void setParams({ [key]: value }),
    clear: () => void setParams(noFilters),
  };
}

const addDays = (day: Date, days: number) =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate() + days);

/** The local calendar days a due range covers, in the contract's `YYYY-MM-DD`. */
export function dueRange(range: IssueDueRange, today = new Date()) {
  switch (range) {
    case 'overdue':
      return { dueTo: toDueDate(addDays(today, -1)) };
    case 'today':
      return { dueFrom: toDueDate(today), dueTo: toDueDate(today) };
    case 'week':
      return { dueFrom: toDueDate(today), dueTo: toDueDate(addDays(today, 6)) };
    case 'month':
      return {
        dueFrom: toDueDate(today),
        dueTo: toDueDate(addDays(today, 29)),
      };
  }
}

/** The URL's filters as the list input's `filters`, or undefined when none is set so the unfiltered cache is reused. */
export function toListFilters(
  values: IssueFilterValues,
  today = new Date()
): ListIssuesInput['filters'] {
  const filters: NonNullable<ListIssuesInput['filters']> = {
    ...(values.status && { status: values.status }),
    ...(values.priority && { priority: values.priority }),
    ...(values.assignee && {
      assigneeId: values.assignee === UNASSIGNED ? null : values.assignee,
    }),
    ...(values.label && { labelId: values.label }),
    ...(values.due && dueRange(values.due, today)),
  };
  return Object.keys(filters).length ? filters : undefined;
}

/** The labels on these issues, once each, by name. Read from an unfiltered list so a filter never hides a choice. */
export function uniqueLabels(issues: readonly { labels: IssueLabel[] }[]) {
  const labels = new Map<string, IssueLabel>();
  for (const issue of issues)
    for (const label of issue.labels)
      if (!labels.has(label.id)) labels.set(label.id, label);
  return [...labels.values()].sort((a, b) => a.name.localeCompare(b.name));
}
