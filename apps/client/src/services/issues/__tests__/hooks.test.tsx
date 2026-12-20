// @vitest-environment jsdom
import type { Issue } from '@conduit/contract';
import { ORPCError } from '@orpc/client';
import {
  QueryClient,
  QueryClientProvider,
  useInfiniteQuery,
} from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useUpdateIssue } from '../hooks';
import { issueQuery, roomIssuesQuery, storeIssue } from '../queries';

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
});
