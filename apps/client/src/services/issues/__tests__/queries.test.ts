import type { Issue } from '@conduit/contract';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import {
  findCachedIssue,
  issueHistoryQuery,
  issueQuery,
  patchCachedIssue,
  roomIssuesQuery,
  storeIssue,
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
  it('keeps newer revisions in filtered collections when an older server copy arrives', () => {
    const { queryClient, list } = seed();
    const filtered = roomIssuesQuery('room', { status: 'TODO' });
    queryClient.setQueryData(filtered.queryKey, list);
    const newer = {
      ...issue('i1', 'ENG-1'),
      revision: 5,
      title: 'Latest edit',
    };

    storeIssue(queryClient, newer);
    storeIssue(queryClient, { ...newer, revision: 4, title: 'Stale edit' });

    expect(queryClient.getQueryData(issueQuery('ENG-1').queryKey)).toEqual(
      newer
    );
    for (const query of [filtered, roomIssuesQuery('room')]) {
      expect(
        queryClient.getQueryData(query.queryKey)?.pages[0]?.issues[0]
      ).toEqual(newer);
    }
  });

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

  it('keeps acknowledged saves and unrelated live changes when a queued save fails', () => {
    const { queryClient } = seed();
    const first = { ...issue('i1', 'ENG-1'), revision: 4, title: 'Saved' };
    storeIssue(queryClient, first);
    const rollback = patchCachedIssue(queryClient, 'i1', { status: 'DONE' });
    const other = { ...issue('i2', 'ENG-2'), revision: 5, title: 'Other edit' };
    storeIssue(queryClient, other);
    rollback();
    expect(queryClient.getQueryData(issueQuery('ENG-1').queryKey)).toEqual(
      first
    );
    expect(
      queryClient.getQueryData(roomIssuesQuery('room').queryKey)?.pages[0]
        ?.issues
    ).toEqual([first, other]);
    const revert = patchCachedIssue(queryClient, 'i1', { status: 'DONE' });
    const newer = { ...first, revision: 5, title: 'Newer' };
    storeIssue(queryClient, newer);
    revert();
    expect(queryClient.getQueryData(issueQuery('ENG-1').queryKey)).toEqual(
      newer
    );
  });

  it('rolls back only its own fields, keeping a later edit shown on top of it', () => {
    const { queryClient } = seed();

    const rollback = patchCachedIssue(queryClient, 'i1', { status: 'DONE' });
    patchCachedIssue(queryClient, 'i1', {
      labels: [{ name: 'Auth', color: 'red' }],
    });
    rollback();

    const detail = queryClient.getQueryData<Issue>(
      issueQuery('ENG-1').queryKey
    );
    expect(detail?.status).toBe('TODO');
    expect(detail?.labels.map((label) => label.name)).toEqual(['Auth']);
  });

  it('returns a rollback function so a failed save can roll back', () => {
    const { queryClient, list } = seed();

    const rollback = patchCachedIssue(queryClient, 'i1', { status: 'DONE' });
    rollback();

    expect(
      queryClient.getQueryData<Issue>(issueQuery('ENG-1').queryKey)?.status
    ).toBe('TODO');
    expect(queryClient.getQueryData(roomIssuesQuery('room').queryKey)).toEqual(
      list
    );
  });

  it('patches and rolls back list pages even when no detail cache entry exists', () => {
    const queryClient = new QueryClient();
    const unfiltered = roomIssuesQuery('room');
    const filtered = roomIssuesQuery('room', { status: 'TODO' });
    const list = {
      pages: [
        { issues: [issue('i2', 'ENG-2')], nextCursor: 'p2' },
        { issues: [issue('i1', 'ENG-1')], nextCursor: null },
      ],
      pageParams: [undefined, 'p2'],
    };
    queryClient.setQueryData(unfiltered.queryKey, list as never);
    queryClient.setQueryData(filtered.queryKey, list as never);

    expect(findCachedIssue(queryClient, 'i1')?.key).toBe('ENG-1');

    const rollbackFirst = patchCachedIssue(queryClient, 'i1', {
      status: 'IN_PROGRESS',
    });
    const rollbackSecond = patchCachedIssue(queryClient, 'i1', {
      priority: 'HIGH',
    });

    expect(
      queryClient.getQueryData(issueQuery('ENG-1').queryKey)
    ).toBeUndefined();
    for (const query of [unfiltered, filtered]) {
      const patched = queryClient.getQueryData<{
        pages: { issues: Issue[] }[];
      }>(query.queryKey)?.pages[1]?.issues[0];
      expect(patched).toMatchObject({
        status: 'IN_PROGRESS',
        priority: 'HIGH',
      });
    }

    rollbackFirst();
    for (const query of [unfiltered, filtered]) {
      const afterFirst = queryClient.getQueryData<{
        pages: { issues: Issue[] }[];
      }>(query.queryKey)?.pages[1]?.issues[0];
      expect(afterFirst).toMatchObject({
        status: 'TODO',
        priority: 'HIGH',
      });
    }

    rollbackSecond();
    expect(queryClient.getQueryData(unfiltered.queryKey)).toEqual(list);
    expect(queryClient.getQueryData(filtered.queryKey)).toEqual(list);
    expect(
      queryClient.getQueryData(issueQuery('ENG-1').queryKey)
    ).toBeUndefined();
  });
});
