import type { Issue } from '@conduit/contract';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import {
  issueHistoryQuery,
  issueQuery,
  patchCachedIssue,
  roomIssuesQuery,
} from '../queries';

const issue = (id: string, key: string): Issue =>
  ({
    id,
    key,
    roomId: 'room',
    title: 'Ship the invite flow',
    status: 'TODO',
    priority: 'NONE',
    assigneeId: null,
    dueDate: null,
    labels: [{ id: 'l1', name: 'Onboarding', color: 'blue' }],
    revision: 3,
  }) as unknown as Issue;

function seed() {
  const queryClient = new QueryClient();
  const list = {
    pages: [
      {
        issues: [issue('i1', 'ENG-1'), issue('i2', 'ENG-2')],
        nextCursor: null,
      },
    ],
    pageParams: [undefined],
  };
  const history = {
    pages: [{ events: [], nextCursor: null }],
    pageParams: [undefined],
  };
  queryClient.setQueryData(roomIssuesQuery('room').queryKey, list as never);
  queryClient.setQueryData(issueQuery('ENG-1').queryKey, issue('i1', 'ENG-1'));
  queryClient.setQueryData(issueHistoryQuery('i1').queryKey, history as never);
  return { queryClient, list, history };
}

describe('patchCachedIssue', () => {
  it('shows a pending patch in the detail and every list, and leaves other issues and history alone', () => {
    const { queryClient, history } = seed();

    patchCachedIssue(queryClient, 'i1', {
      status: 'DONE',
      labels: [
        { name: 'Onboarding', color: 'blue' },
        { name: 'Auth', color: 'red' },
      ],
    });

    const detail = queryClient.getQueryData<Issue>(
      issueQuery('ENG-1').queryKey
    );
    expect(detail?.status).toBe('DONE');
    expect(detail?.revision).toBe(3);
    expect(detail?.labels).toEqual([
      { id: 'l1', name: 'Onboarding', color: 'blue' },
      { id: 'pending:Auth', name: 'Auth', color: 'red' },
    ]);
    const pages = queryClient.getQueryData<{ pages: { issues: Issue[] }[] }>(
      roomIssuesQuery('room').queryKey
    );
    expect(pages?.pages[0]?.issues.map((each) => each.status)).toEqual([
      'DONE',
      'TODO',
    ]);
    expect(queryClient.getQueryData(issueHistoryQuery('i1').queryKey)).toEqual(
      history
    );
  });

  it('returns the data it replaced so a failed save can roll back', () => {
    const { queryClient, list } = seed();

    const previous = patchCachedIssue(queryClient, 'i1', { status: 'DONE' });
    previous.forEach(([queryKey, data]) =>
      queryClient.setQueryData(queryKey, data)
    );

    expect(
      queryClient.getQueryData<Issue>(issueQuery('ENG-1').queryKey)?.status
    ).toBe('TODO');
    expect(queryClient.getQueryData(roomIssuesQuery('room').queryKey)).toEqual(
      list
    );
  });
});
