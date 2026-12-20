import type { IssueStatus } from '@conduit/contract';
import type { Route } from 'next';

export const ISSUE_STATUS_LABELS: Record<IssueStatus, string> = {
  BACKLOG: 'Backlog',
  TODO: 'Todo',
  IN_PROGRESS: 'In progress',
  DONE: 'Done',
  CANCELED: 'Canceled',
};

/** The issue's detail in its channel's Issues tab, such as `/channels/abc?tab=issues&issue=ENG-42`. */
export function issueHref(issue: { roomId: string; key: string }): Route {
  const params = new URLSearchParams({ tab: 'issues', issue: issue.key });
  return `/channels/${issue.roomId}?${params}` as Route;
}
