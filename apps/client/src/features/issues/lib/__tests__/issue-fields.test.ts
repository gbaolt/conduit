import type { Issue } from '@conduit/contract';
import { describe, expect, it } from 'vitest';

import {
  dueLabel,
  formatDueDate,
  fromDueDate,
  groupIssuesByStatus,
  isIssueOverdue,
  toDueDate,
} from '../issue-fields';
import { issueHref } from '../issue-href';

const issue = (id: string, status: Issue['status']) =>
  ({ id, status }) as Issue;

describe('groupIssuesByStatus', () => {
  it('puts open work first, skips empty statuses, and keeps the server order', () => {
    const groups = groupIssuesByStatus([
      issue('a', 'DONE'),
      issue('b', 'TODO'),
      issue('c', 'IN_PROGRESS'),
      issue('d', 'TODO'),
    ]);

    expect(groups.map((group) => group.status)).toEqual([
      'IN_PROGRESS',
      'TODO',
      'DONE',
    ]);
    expect(groups[1]!.issues.map((each) => each.id)).toEqual(['b', 'd']);
  });
});

describe('due dates', () => {
  it('formats a date-only value without moving it a day', () => {
    expect(formatDueDate('2026-12-18')).toBe('Dec 18');
    expect(formatDueDate('2026-12-18', true)).toBe('Fri, Dec 18');
  });

  it('names the year of a due date only when it is another year', () => {
    const now = new Date(2026, 11, 23, 12);
    expect(dueLabel('2026-12-28', now)).toBe('Due Dec 28');
    expect(dueLabel('2027-01-04', now)).toBe('Due Jan 4, 2027');
  });

  it('round-trips a picked calendar day', () => {
    expect(toDueDate(fromDueDate('2027-01-05'))).toBe('2027-01-05');
  });
});

describe('issueHref', () => {
  it('opens the issue in its channel Issues tab', () => {
    expect(issueHref({ roomId: 'r1', key: 'ENG-42' })).toBe(
      '/channels/r1?tab=issues&issue=ENG-42'
    );
  });
});

describe('isIssueOverdue', () => {
  const today = new Date(2026, 11, 20);

  it('is true only for open work due before today', () => {
    expect(
      isIssueOverdue({ dueDate: '2026-12-19', status: 'TODO' }, today)
    ).toBe(true);
    expect(
      isIssueOverdue({ dueDate: '2026-12-20', status: 'TODO' }, today)
    ).toBe(false);
    expect(isIssueOverdue({ dueDate: null, status: 'TODO' }, today)).toBe(
      false
    );
    expect(
      isIssueOverdue({ dueDate: '2026-12-01', status: 'DONE' }, today)
    ).toBe(false);
    expect(
      isIssueOverdue({ dueDate: '2026-12-01', status: 'CANCELED' }, today)
    ).toBe(false);
  });
});
