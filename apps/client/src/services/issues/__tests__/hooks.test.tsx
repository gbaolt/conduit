// @vitest-environment jsdom
import type { Issue } from '@conduit/contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useUpdateIssue } from '../hooks';
import { issueQuery } from '../queries';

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
} as unknown as Issue;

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
