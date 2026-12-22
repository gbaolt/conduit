import {
  type Issue,
  type IssuePriority,
  IssuePrioritySchema,
  type IssueStatus,
  IssueStatusSchema,
} from '@conduit/contract';

export const issueStatusLabels: Record<IssueStatus, string> = {
  BACKLOG: 'Backlog',
  TODO: 'Todo',
  IN_PROGRESS: 'In progress',
  DONE: 'Done',
  CANCELED: 'Canceled',
};

export const issuePriorityLabels: Record<IssuePriority, string> = {
  NONE: 'No priority',
  URGENT: 'Urgent',
  HIGH: 'High',
  MEDIUM: 'Medium',
  LOW: 'Low',
};

/** Pickers list statuses in workflow order. */
export const issueStatuses = IssueStatusSchema.options;
export const issuePriorities = IssuePrioritySchema.options;

/** The list groups open work first, then finished work. */
export const listStatuses: readonly IssueStatus[] = [
  'IN_PROGRESS',
  'TODO',
  'BACKLOG',
  'DONE',
  'CANCELED',
];

/** The issues in one group per status that has any, in `listStatuses` order, each keeping the server's order. */
export function groupIssuesByStatus(issues: readonly Issue[]) {
  return listStatuses.flatMap((status) => {
    const inStatus = issues.filter((issue) => issue.status === status);
    return inStatus.length ? [{ status, issues: inStatus }] : [];
  });
}

const dueFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const dueFormatYear = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});
const dueFormatLong = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

/** A date-only `YYYY-MM-DD` as "Dec 18", read in UTC so no time zone moves it a day. */
export const formatDueDate = (date: string, long = false) =>
  (long ? dueFormatLong : dueFormat).format(new Date(`${date}T00:00:00Z`));

/** "Due Dec 28", with the year once it is not this one. */
export function dueLabel(date: string, now = new Date()) {
  const due = new Date(`${date}T00:00:00Z`);
  const format =
    due.getUTCFullYear() === now.getFullYear() ? dueFormat : dueFormatYear;
  return `Due ${format.format(due)}`;
}

/** A calendar day picked in the browser's zone, as the contract's `YYYY-MM-DD`. */
export const toDueDate = (day: Date) =>
  [
    day.getFullYear(),
    String(day.getMonth() + 1).padStart(2, '0'),
    String(day.getDate()).padStart(2, '0'),
  ].join('-');

/** The contract's `YYYY-MM-DD` as a local calendar day, for the date picker. */
export const fromDueDate = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year!, month! - 1, day);
};

/** True when an open issue's due day is before `today`, a local calendar day. Done and canceled work is never overdue. */
export const isIssueOverdue = (
  issue: Pick<Issue, 'dueDate' | 'status'>,
  today = new Date()
) =>
  issue.dueDate !== null &&
  issue.status !== 'DONE' &&
  issue.status !== 'CANCELED' &&
  issue.dueDate < toDueDate(today);
