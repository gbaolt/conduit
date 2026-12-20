// @vitest-environment jsdom
import {
  type Issue,
  IssueFieldsSchema,
  RoomSchema,
  type RoomTabsState,
} from '@conduit/contract';
import {
  InfiniteQueryObserver,
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { channelsQuery } from '@/services/channels/queries';
import { roomTabsQuery } from '@/services/room-tabs/queries';
import { roomQuery } from '@/services/rooms/queries';

import {
  useCreateIssue,
  useEnableIssues,
  usePreviewIssue,
  useUpdateIssue,
} from '../hooks';
import { issueQuery, roomIssuesQuery, workspaceIssuesQuery } from '../queries';

const update = vi.hoisted(() => vi.fn());
vi.mock('@/lib/orpc', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  client: { issues: { update } },
}));
vi.mock('@conduit/ui/components/toast', () => ({
  toast: { error: vi.fn() },
}));

const base = {
  id: `issue-${Math.random()}`,
  key: 'ENG-1',
  roomId: 'room',
  title: 'Fix login',
  status: 'TODO',
  priority: 'NONE',
  assigneeId: null,
  dueDate: null,
  labels: [],
  revision: 1,
  description: '',
  number: 1,
  creatorId: 'creator',
  rootId: 'root',
  sourceMessageId: null,
  createdAt: new Date(),
  updatedAt: new Date(),
} satisfies Issue;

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
      ...(['assigned', 'created', 'unassigned'] as const).map(
        workspaceIssuesQuery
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
  const queryClient = new QueryClient();
  queryClient.setQueryData(issueQuery('ENG-1').queryKey, base);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useUpdateIssue(), { wrapper });
  const shown = () =>
    queryClient.getQueryData<Issue>(issueQuery('ENG-1').queryKey)!;
  return { result, shown };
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
});
