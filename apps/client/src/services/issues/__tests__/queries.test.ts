// @vitest-environment jsdom
import { type Issue, IssueSchema } from '@conduit/contract';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  findCachedIssue,
  flattenIssues,
  issueHistoryQuery,
  issueQuery,
  patchCachedIssue,
  roomIssuesQuery,
  storeIssue,
  workspaceIssuesQuery,
} from '../queries';

afterEach(() => vi.restoreAllMocks());

describe('workspaceIssuesQuery', () => {
  it.each(['assigned', 'created', 'unassigned'] as const)(
    'loads %s issues across rooms and follows cursors until the last page',
    async (scope) => {
      const first = IssueSchema.parse({
        ...issue('i1', 'ENG-1'),
        description: '',
        number: 1,
        creatorId: 'creator',
        rootId: 'root',
        sourceMessageId: null,
        labels: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const second = { ...first, id: 'i2', key: 'OPS-1', roomId: 'other-room' };
      const inputs: unknown[] = [];
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const request = new Request(input, init);
        const body = await request.json();
        inputs.push(body);
        expect(new URL(request.url).pathname).toBe('/issues/list');
        return Response.json(
          body.cursor
            ? { issues: [second], nextCursor: null }
            : { issues: [first], nextCursor: 'next-page' }
        );
      });
      const queryClient = new QueryClient();
      try {
        const result = await queryClient.fetchInfiniteQuery({
          ...workspaceIssuesQuery(scope),
          pages: 3,
        });
        expect(result.pages.map((page) => page.issues)).toEqual([
          [first],
          [second],
        ]);
        expect(inputs).toEqual([
          { scope, limit: 100 },
          { scope, cursor: 'next-page', limit: 100 },
        ]);
        expect(result.pageParams).toEqual([undefined, 'next-page']);
      } finally {
        queryClient.clear();
      }
    }
  );

  it('keeps each workspace scope and room list in a separate cache entry', () => {
    const queryClient = new QueryClient();
    const scopes = ['assigned', 'created', 'unassigned'] as const;
    for (const scope of scopes) {
      queryClient.setQueryData(workspaceIssuesQuery(scope).queryKey, {
        pages: [{ issues: [issue(scope, `${scope}-1`)], nextCursor: null }],
        pageParams: [undefined],
      });
    }
    for (const scope of scopes) {
      expect(
        queryClient.getQueryData(workspaceIssuesQuery(scope).queryKey)?.pages[0]
          ?.issues[0]?.id
      ).toBe(scope);
    }
    expect(
      queryClient.getQueryData(roomIssuesQuery('room').queryKey)
    ).toBeUndefined();
    queryClient.clear();
  });
});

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

  it('optimistically reorders across paginated room pages and rolls back without clobbering unrelated edits', () => {
    const queryClient = new QueryClient();
    const roomQuery = roomIssuesQuery('room');
    const workspaceQuery = workspaceIssuesQuery('assigned');
    const i1 = { ...issue('i1', 'ENG-1'), rank: 100 } as Issue;
    const i2 = { ...issue('i2', 'ENG-2'), rank: 200 } as Issue;
    const i3 = { ...issue('i3', 'ENG-3'), rank: 300 } as Issue;
    const pages = {
      pages: [
        { issues: [i1, i2], nextCursor: 'p2' },
        { issues: [i3], nextCursor: null },
      ],
      pageParams: [undefined, 'p2'],
    };
    queryClient.setQueryData(roomQuery.queryKey, pages as never);
    queryClient.setQueryData(workspaceQuery.queryKey, pages as never);

    const rollback = patchCachedIssue(queryClient, 'i3', {
      status: 'IN_PROGRESS',
      position: { beforeId: 'i1' },
    });

    const movedRoom = queryClient.getQueryData<{
      pages: { issues: Issue[]; nextCursor: string | null }[];
    }>(roomQuery.queryKey)!;
    expect(movedRoom.pages[0]!.issues.map((each) => each.id)).toEqual([
      'i3',
      'i1',
    ]);
    expect(movedRoom.pages[0]!.nextCursor).toBe('p2');
    expect(movedRoom.pages[1]!.issues.map((each) => each.id)).toEqual(['i2']);
    expect(movedRoom.pages[0]!.issues[0]!.status).toBe('IN_PROGRESS');
    // Workspace lists update status in place without applying room-specific reorder.
    const workspacePages = queryClient.getQueryData<{
      pages: { issues: Issue[] }[];
    }>(workspaceQuery.queryKey)!;
    expect(workspacePages.pages[1]!.issues[0]!.id).toBe('i3');
    expect(workspacePages.pages[1]!.issues[0]!.status).toBe('IN_PROGRESS');

    // An unrelated live update to i1 survives the rollback of i3.
    const editedI1 = { ...i1, revision: 4, title: 'Renamed live' };
    storeIssue(queryClient, editedI1);

    rollback();
    const restoredRoom = queryClient.getQueryData<{
      pages: { issues: Issue[] }[];
    }>(roomQuery.queryKey)!;
    expect(flattenIssues(restoredRoom as never).map((each) => each.id)).toEqual(
      ['i1', 'i2', 'i3']
    );
    expect(restoredRoom.pages[0]!.issues[0]!.title).toBe('Renamed live');
    expect(restoredRoom.pages[1]!.issues[0]!.status).toBe('TODO');
  });

  it('sorts room issues by server rank on storeIssue and deduplicates across paginated pages in flattenIssues', () => {
    const queryClient = new QueryClient();
    const roomQuery = roomIssuesQuery('room');
    const i1 = { ...issue('i1', 'ENG-1'), rank: 100 } as Issue;
    const i2 = { ...issue('i2', 'ENG-2'), rank: 200 } as Issue;
    queryClient.setQueryData(roomQuery.queryKey, {
      pages: [
        { issues: [i1, i2], nextCursor: 'p2' },
        { issues: [i2], nextCursor: null },
      ],
      pageParams: [undefined, 'p2'],
    } as never);

    expect(
      flattenIssues(queryClient.getQueryData(roomQuery.queryKey)).map(
        (each) => each.id
      )
    ).toEqual(['i1', 'i2']);

    storeIssue(queryClient, { ...i2, revision: 4, rank: 50 } as Issue);
    expect(
      flattenIssues(queryClient.getQueryData(roomQuery.queryKey)).map(
        (each) => each.id
      )
    ).toEqual(['i2', 'i1']);
  });
});
