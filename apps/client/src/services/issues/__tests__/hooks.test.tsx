// @vitest-environment jsdom
import {
  type Issue,
  IssueFieldsSchema,
  RoomSchema,
  type RoomTabsState,
} from '@conduit/contract';
import { ORPCError } from '@orpc/client';
import {
  InfiniteQueryObserver,
  QueryClient,
  QueryClientProvider,
  QueryObserver,
  useInfiniteQuery,
} from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { channelsQuery } from '@/services/channels/queries';
import { roomTabsQuery } from '@/services/room-tabs/queries';
import { roomQuery } from '@/services/rooms/queries';

import {
  useCreateIssue,
  useEnableIssues,
  usePreviewIssue,
  useUpdateIssue,
} from '../hooks';
import {
  issueQuery,
  roomIssuesQuery,
  storeIssue,
  workspaceIssuesQuery,
} from '../queries';

const update = vi.hoisted(() => vi.fn());
vi.mock('@/lib/orpc', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  client: { issues: { update } },
}));
vi.mock('@conduit/ui/components/toast', () => ({
  toast: { error: vi.fn() },
}));

const base: Issue = {
  id: `issue-${Math.random()}`,
  key: 'ENG-1',
  roomId: 'room',
  number: 1,
  creatorId: 'creator',
  rootId: 'root',
  sourceMessageId: null,
  title: 'Fix login',
  description: '',
  status: 'TODO',
  priority: 'NONE',
  assigneeId: null,
  dueDate: null,
  labels: [],
  revision: 1,
  createdAt: new Date('2026-12-01'),
  updatedAt: new Date('2026-12-01'),
};

beforeEach(() => {
  update.mockReset();
});

afterEach(() => vi.restoreAllMocks());

function renderMutation<T>(hook: () => T) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { ...renderHook(hook, { wrapper }), queryClient };
}

describe('usePreviewIssue', () => {
  const draft = {
    roomId: 'room',
    sourceMessageId: 'source-reply',
    fields: IssueFieldsSchema.parse({ title: 'File this reply' }),
  };

  it('returns the previewed draft and confirmation without creating an issue', async () => {
    const preview = {
      roomId: draft.roomId,
      fields: draft.fields,
      confirmation: 'confirmed',
    };
    const requests: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const request = new Request(input, init);
      requests.push(new URL(request.url).pathname);
      expect(await request.json()).toEqual(draft);
      return Response.json(preview);
    });
    const { result, queryClient, unmount } = renderMutation(usePreviewIssue);
    try {
      await act(async () => {
        expect(await result.current.mutateAsync(draft)).toEqual(preview);
      });
      expect(requests).toEqual(['/issues/preview']);
      expect(
        queryClient.getQueryData(issueQuery(base.key).queryKey)
      ).toBeUndefined();
    } finally {
      unmount();
      queryClient.clear();
    }
  });

  it('exposes a preview rejection to its caller', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(
      new Error('Network unavailable')
    );
    const { result, queryClient, unmount } = renderMutation(usePreviewIssue);
    try {
      await act(async () => {
        await expect(result.current.mutateAsync(draft)).rejects.toThrow(
          'Network unavailable'
        );
      });
    } finally {
      unmount();
      queryClient.clear();
    }
  });
});

describe('useCreateIssue', () => {
  it('refreshes active room and workspace lists and stores the created detail', async () => {
    const { result, queryClient, unmount } = renderMutation(useCreateIssue);
    const queries = [
      roomIssuesQuery('room'),
      ...(['assigned', 'created', 'unassigned'] as const).map((scope) =>
        workspaceIssuesQuery(scope)
      ),
    ];
    let created = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const request = new Request(input, init);
      const path = new URL(request.url).pathname;
      if (path === '/issues') {
        created = true;
        return Response.json(base);
      }
      expect(path).toBe('/issues/list');
      return Response.json({ issues: created ? [base] : [], nextCursor: null });
    });
    const observers = queries.map((query) => {
      queryClient.setQueryData(query.queryKey, {
        pages: [{ issues: [], nextCursor: null }],
        pageParams: [undefined],
      });
      return new InfiniteQueryObserver(queryClient, query);
    });
    const unsubscribe = observers.map((observer) =>
      observer.subscribe(() => {})
    );
    try {
      await act(async () => {
        await result.current.mutateAsync({
          roomId: 'room',
          requestKey: 'create-request',
          fields: IssueFieldsSchema.parse({ title: base.title }),
        });
      });
      for (const query of queries) {
        expect(
          queryClient.getQueryData(query.queryKey)?.pages[0]?.issues
        ).toEqual([base]);
      }
      expect(queryClient.getQueryData(issueQuery(base.key).queryKey)).toEqual(
        base
      );
    } finally {
      unsubscribe.forEach((stop) => stop());
      unmount();
      queryClient.clear();
    }
  });
});

describe('useEnableIssues', () => {
  it('refreshes the prefix in cached channels, room details and tabs', async () => {
    const { result, queryClient, unmount } = renderMutation(useEnableIssues);
    const room = RoomSchema.parse({
      id: 'room',
      organizationId: 'workspace',
      kind: 'channel',
      name: 'engineering',
      topic: null,
      description: null,
      visibility: 'public',
      permissions: {
        post: 'everyone',
        reply: 'everyone',
        mentionEveryone: 'everyone',
        tabs: 'everyone',
      },
      isDefault: false,
      archivedAt: null,
      memberCount: 1,
      createdById: null,
      createdAt: new Date(),
      membership: null,
      archivedByName: null,
      issuePrefix: null,
    });
    const tabs: RoomTabsState = {
      issuePrefix: null,
      layout: { order: ['messages'], hidden: [] },
      folders: [],
      bookmarks: [],
    };
    queryClient.setQueryData(channelsQuery.queryKey, [room]);
    queryClient.setQueryData(roomQuery('room').queryKey, room);
    queryClient.setQueryData(roomTabsQuery('room').queryKey, tabs);
    const observers = [
      new QueryObserver(queryClient, channelsQuery),
      new QueryObserver(queryClient, roomQuery('room')),
      new QueryObserver(queryClient, roomTabsQuery('room')),
    ];
    const unsubscribe = observers.map((observer) =>
      observer.subscribe(() => {})
    );
    let prefix: string | null = null;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const request = new Request(input, init);
      const path = new URL(request.url).pathname;
      if (path === '/issues/enable') {
        prefix = 'ENG';
        return Response.json({ roomId: 'room', prefix });
      }
      if (path === '/channels')
        return Response.json([{ ...room, issuePrefix: prefix }]);
      if (path === '/rooms/room')
        return Response.json({ ...room, issuePrefix: prefix });
      expect(path).toBe('/rooms/room/tabs');
      return Response.json({ ...tabs, issuePrefix: prefix });
    });
    try {
      await act(async () => {
        await result.current.mutateAsync({ roomId: 'room', prefix: 'ENG' });
      });
      expect(
        queryClient.getQueryData(channelsQuery.queryKey)?.[0]?.issuePrefix
      ).toBe('ENG');
      expect(
        queryClient.getQueryData(roomQuery('room').queryKey)?.issuePrefix
      ).toBe('ENG');
      expect(
        queryClient.getQueryData(roomTabsQuery('room').queryKey)?.issuePrefix
      ).toBe('ENG');
    } finally {
      unsubscribe.forEach((stop) => stop());
      unmount();
      queryClient.clear();
    }
  });
});

function setup() {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: 2, retryDelay: 0 } },
  });
  queryClient.setQueryData(issueQuery('ENG-1').queryKey, base);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useUpdateIssue(), { wrapper });
  const shown = () =>
    queryClient.getQueryData<Issue>(issueQuery('ENG-1').queryKey)!;
  return { result, shown, queryClient, wrapper };
}

describe('useUpdateIssue', () => {
  it('shows a queued save at once and keeps it shown when the earlier save returns', async () => {
    const answers: ((issue: Issue) => void)[] = [];
    update.mockImplementation(
      () => new Promise<Issue>((resolve) => answers.push(resolve))
    );
    const { result, shown } = setup();

    act(() => {
      result.current.mutate({
        id: base.id,
        expectedRevision: 1,
        patch: { status: 'DONE' },
      });
      result.current.mutate({
        id: base.id,
        expectedRevision: 1,
        patch: { title: 'Fix sign in' },
      });
    });
    expect(shown()).toMatchObject({ status: 'DONE', title: 'Fix sign in' });
    await vi.waitFor(() => expect(answers).toHaveLength(1));

    await act(async () =>
      answers[0]!({ ...base, status: 'DONE', revision: 2 })
    );
    expect(shown()).toMatchObject({
      status: 'DONE',
      title: 'Fix sign in',
      revision: 2,
    });

    await vi.waitFor(() => expect(answers).toHaveLength(2));
    // The queued save starts from the revision the first one produced.
    expect(update.mock.calls[1]![0]).toMatchObject({ expectedRevision: 2 });
    await act(async () =>
      answers[1]!({
        ...base,
        status: 'DONE',
        title: 'Fix sign in',
        revision: 3,
      })
    );
    expect(shown()).toMatchObject({ title: 'Fix sign in', revision: 3 });
  });

  it('rolls back only the failed save', async () => {
    update.mockRejectedValueOnce(new Error('Network'));
    const { result, shown } = setup();

    await act(async () => {
      result.current.mutate({
        id: base.id,
        expectedRevision: 1,
        patch: { status: 'DONE' },
      });
    });

    await vi.waitFor(() => expect(shown().status).toBe('TODO'));
  });

  it.each(['success', 'conflict'] as const)(
    'refetches active filtered membership after %s without retrying stale writes',
    async (outcome) => {
      const current = { ...base, status: 'DONE' as const, revision: 2 };
      const conflict = new ORPCError('ISSUE_CONFLICT', {
        data: { current },
      });
      if (outcome === 'success') update.mockResolvedValueOnce(current);
      else update.mockRejectedValueOnce(conflict);
      const { result, shown, queryClient, wrapper } = setup();
      const todoPage = vi.fn().mockResolvedValue({
        issues: [],
        nextCursor: null,
      });
      const donePage = vi.fn().mockResolvedValue({
        issues: [current],
        nextCursor: null,
      });
      const todo = renderHook(
        () =>
          useInfiniteQuery({
            ...roomIssuesQuery('room', { status: 'TODO' }),
            queryFn: todoPage,
            initialData: {
              pages: [{ issues: [base], nextCursor: null }],
              pageParams: [undefined],
            },
            staleTime: Infinity,
          }),
        { wrapper }
      );
      const done = renderHook(
        () =>
          useInfiniteQuery({
            ...roomIssuesQuery('room', { status: 'DONE' }),
            queryFn: donePage,
            initialData: {
              pages: [{ issues: [], nextCursor: null }],
              pageParams: [undefined],
            },
            staleTime: Infinity,
          }),
        { wrapper }
      );
      const inactive = roomIssuesQuery('room', { priority: 'HIGH' });
      queryClient.setQueryData(inactive.queryKey, {
        pages: [{ issues: [], nextCursor: null }],
        pageParams: [undefined],
      });

      await act(async () => {
        await result.current
          .mutateAsync({
            id: base.id,
            expectedRevision: 1,
            patch: { status: 'DONE' },
          })
          .catch((error: unknown) => {
            expect(outcome).toBe('conflict');
            expect(error).toBe(conflict);
          });
      });

      await vi.waitFor(() => {
        expect(todo.result.current.data?.pages[0]?.issues).toEqual([]);
        expect(done.result.current.data?.pages[0]?.issues).toEqual([current]);
      });
      expect(todoPage).toHaveBeenCalledTimes(1);
      expect(donePage).toHaveBeenCalledTimes(1);
      expect(queryClient.getQueryState(inactive.queryKey)?.isInvalidated).toBe(
        true
      );
      expect(update).toHaveBeenCalledTimes(1);
      expect(shown()).toEqual(current);
      todo.unmount();
      done.unmount();
    }
  );

  it('keeps a newer cached revision when a stale write conflicts', async () => {
    const current = { ...base, revision: 2, title: 'Conflicting edit' };
    const newer = { ...base, revision: 3, title: 'Latest live edit' };
    update.mockRejectedValueOnce(
      new ORPCError('ISSUE_CONFLICT', { data: { current } })
    );
    const { result, shown, queryClient } = setup();
    storeIssue(queryClient, newer);

    await act(async () => {
      await result.current
        .mutateAsync({
          id: base.id,
          expectedRevision: 1,
          patch: { status: 'DONE' },
        })
        .catch(() => {});
    });

    expect(shown()).toEqual(newer);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('keeps optimistic patches and rolls back cleanly in a list-only cache without detail entries', async () => {
    const listIssue: Issue = { ...base, id: 'issue-list-only', key: 'ENG-9' };
    const answers: ((issue: Issue) => void)[] = [];
    update.mockImplementation(
      () => new Promise<Issue>((resolve) => answers.push(resolve))
    );
    const queryClient = new QueryClient({
      defaultOptions: { mutations: { retry: 2, retryDelay: 0 } },
    });
    const listQuery = roomIssuesQuery('room');
    queryClient.setQueryData(listQuery.queryKey, {
      pages: [{ issues: [listIssue], nextCursor: null }],
      pageParams: [undefined],
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useUpdateIssue(), { wrapper });
    const listItem = () =>
      queryClient.getQueryData<{ pages: { issues: Issue[] }[] }>(
        listQuery.queryKey
      )?.pages[0]?.issues[0];

    act(() => {
      result.current.mutate({
        id: listIssue.id,
        expectedRevision: 1,
        patch: { status: 'IN_PROGRESS' },
      });
      result.current.mutate({
        id: listIssue.id,
        expectedRevision: 1,
        patch: { priority: 'HIGH' },
      });
    });

    expect(listItem()).toMatchObject({
      status: 'IN_PROGRESS',
      priority: 'HIGH',
    });
    expect(
      queryClient.getQueryData(issueQuery(listIssue.key).queryKey)
    ).toBeUndefined();

    await vi.waitFor(() => expect(answers).toHaveLength(1));
    await act(async () =>
      answers[0]!({ ...listIssue, status: 'IN_PROGRESS', revision: 2 })
    );
    expect(listItem()).toMatchObject({
      status: 'IN_PROGRESS',
      priority: 'HIGH',
      revision: 2,
    });

    await vi.waitFor(() => expect(answers).toHaveLength(2));
    expect(update.mock.calls[1]![0]).toMatchObject({ expectedRevision: 2 });
    await act(async () =>
      answers[1]!({
        ...listIssue,
        status: 'IN_PROGRESS',
        priority: 'HIGH',
        revision: 3,
      })
    );
    expect(listItem()).toMatchObject({
      status: 'IN_PROGRESS',
      priority: 'HIGH',
      revision: 3,
    });

    // A subsequent failure in a fresh list-only cache rolls back the list page.
    const rollbackIssue: Issue = {
      ...base,
      id: 'issue-list-rollback',
      key: 'ENG-10',
    };
    const rollbackClient = new QueryClient();
    rollbackClient.setQueryData(listQuery.queryKey, {
      pages: [{ issues: [rollbackIssue], nextCursor: null }],
      pageParams: [undefined],
    });
    const rollbackWrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={rollbackClient}>
        {children}
      </QueryClientProvider>
    );
    const rollbackHook = renderHook(() => useUpdateIssue(), {
      wrapper: rollbackWrapper,
    });
    update.mockRejectedValueOnce(new Error('Network'));

    await act(async () => {
      rollbackHook.result.current.mutate({
        id: rollbackIssue.id,
        expectedRevision: 1,
        patch: { status: 'DONE' },
      });
    });

    await vi.waitFor(() =>
      expect(
        rollbackClient.getQueryData<{ pages: { issues: Issue[] }[] }>(
          listQuery.queryKey
        )?.pages[0]?.issues[0]?.status
      ).toBe('TODO')
    );
  });

  it('keeps a queued reorder position on top of an earlier server response', async () => {
    const i1: Issue = {
      ...base,
      id: 'ord-1',
      key: 'ENG-11',
      rank: 100,
    } as Issue;
    const i2: Issue = {
      ...base,
      id: 'ord-2',
      key: 'ENG-12',
      rank: 200,
    } as Issue;
    const i3: Issue = {
      ...base,
      id: 'ord-3',
      key: 'ENG-13',
      rank: 300,
    } as Issue;
    const answers: ((issue: Issue) => void)[] = [];
    update.mockImplementation(
      () => new Promise<Issue>((resolve) => answers.push(resolve))
    );
    const queryClient = new QueryClient({
      defaultOptions: { mutations: { retry: 0 } },
    });
    const listQuery = roomIssuesQuery('room');
    queryClient.setQueryData(listQuery.queryKey, {
      pages: [{ issues: [i1, i2, i3], nextCursor: null }],
      pageParams: [undefined],
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useUpdateIssue(), { wrapper });
    const order = () =>
      queryClient
        .getQueryData<{ pages: { issues: Issue[] }[] }>(listQuery.queryKey)
        ?.pages[0]?.issues.map((each) => each.id);

    act(() => {
      result.current.mutate({
        id: i3.id,
        expectedRevision: 1,
        patch: { status: 'TODO', position: { beforeId: i2.id } },
      });
      result.current.mutate({
        id: i3.id,
        expectedRevision: 1,
        patch: { status: 'TODO', position: { beforeId: i1.id } },
      });
    });

    expect(order()).toEqual(['ord-3', 'ord-1', 'ord-2']);
    await vi.waitFor(() => expect(answers).toHaveLength(1));

    // When the first move settles at rank 150, the still-pending second move keeps ord-3 before ord-1.
    await act(async () =>
      answers[0]!({ ...i3, revision: 2, rank: 150 } as Issue)
    );
    expect(order()).toEqual(['ord-3', 'ord-1', 'ord-2']);

    await vi.waitFor(() => expect(answers).toHaveLength(2));
    expect(update.mock.calls[1]![0]).toMatchObject({
      expectedRevision: 2,
      patch: { status: 'TODO', position: { beforeId: i1.id } },
    });
    await act(async () =>
      answers[1]!({ ...i3, revision: 3, rank: 50 } as Issue)
    );
    expect(order()).toEqual(['ord-3', 'ord-1', 'ord-2']);
  });
});
