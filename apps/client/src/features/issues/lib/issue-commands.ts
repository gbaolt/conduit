import type { Issue, IssueStatus } from '@conduit/contract';

import type { IssueOrderPatch } from '@/services/issues/order';

import { issueStatuses } from './issue-fields';

export type IssueField = 'status' | 'priority' | 'assignee' | 'labels';
export type IssueLayout = 'list' | 'board';
export type IssueDirection =
  | 'next'
  | 'previous'
  | 'up'
  | 'down'
  | 'left'
  | 'right';

export type IssueCommand =
  | { type: 'focus'; direction: IssueDirection }
  | { type: 'open' }
  | { type: 'edit'; field: IssueField };

export type IssuePatch = IssueOrderPatch;

const fieldKeys: Record<string, IssueField> = {
  s: 'status',
  p: 'priority',
  a: 'assignee',
  l: 'labels',
};

type KeyPress = Pick<
  KeyboardEvent,
  'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'isComposing'
>;

/** The command a key press on a focused issue asks for. A chord with a modifier, or a press mid-composition, is never one. */
export function issueCommandOf(
  event: KeyPress,
  layout: IssueLayout
): IssueCommand | null {
  if (
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey ||
    event.isComposing
  )
    return null;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  const board = layout === 'board';
  switch (key) {
    case 'j':
      return { type: 'focus', direction: 'next' };
    case 'k':
      return { type: 'focus', direction: 'previous' };
    case 'ArrowDown':
      return { type: 'focus', direction: board ? 'down' : 'next' };
    case 'ArrowUp':
      return { type: 'focus', direction: board ? 'up' : 'previous' };
    case 'ArrowLeft':
      return board ? { type: 'focus', direction: 'left' } : null;
    case 'ArrowRight':
      return board ? { type: 'focus', direction: 'right' } : null;
    case 'Enter':
      return { type: 'open' };
  }
  const field = fieldKeys[key];
  return field ? { type: 'edit', field } : null;
}

/** The board shows every status as a column, in workflow order, even an empty one. */
export const boardColumns: readonly IssueStatus[] = issueStatuses;

/** Each status's issue keys, keeping the server's order inside a status. */
export function issuesByStatus(
  issues: readonly Issue[],
  statuses: readonly IssueStatus[] = boardColumns
) {
  const columns = Object.fromEntries(
    statuses.map((status) => [status, [] as string[]])
  ) as Record<IssueStatus, string[]>;
  for (const issue of issues) columns[issue.status].push(issue.key);
  return columns;
}

/** Each column's issue keys, keeping the server's order inside a column. */
export function issueColumns(issues: readonly Issue[]) {
  return issuesByStatus(issues, boardColumns);
}

/** The one field a keyboard or board save changes. */
export function patchField(patch: IssuePatch): IssueField | null {
  if (patch.status !== undefined) return 'status';
  if (patch.priority !== undefined) return 'priority';
  if (patch.assigneeId !== undefined) return 'assignee';
  if (patch.labels !== undefined) return 'labels';
  return null;
}
