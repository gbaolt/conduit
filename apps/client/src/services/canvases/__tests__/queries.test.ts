// @vitest-environment jsdom
import { IssueFieldsSchema, IssueSchema } from '@conduit/contract';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { client, orpc } from '@/lib/orpc';

import { canvasIssueQuery } from '../queries';

vi.mock('@/lib/orpc', async () => {
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  const client = { issues: { get: vi.fn() } };
  return { client, orpc: createTanstackQueryUtils(client) };
});

const issue = IssueSchema.parse({
  ...IssueFieldsSchema.parse({ title: 'Original issue' }),
  id: 'issue-1',
  key: 'ENG-1',
  number: 1,
  roomId: 'private-room',
  rootId: 'root',
  creatorId: 'author',
  sourceMessageId: null,
  revision: 1,
  createdAt: new Date(0),
  updatedAt: new Date(0),
});
const get = vi.mocked(client.issues.get);
let queryClient: QueryClient;

beforeEach(() => {
  vi.useFakeTimers();
  get.mockReset();
  queryClient = new QueryClient();
});
afterEach(() => {
  queryClient.clear();
  vi.useRealTimers();
});

describe('canvasIssueQuery', () => {
  it('revalidates a cached issue on mount and exposes a failed access check without retrying', async () => {
    const options = canvasIssueQuery(issue.id);
    queryClient.setQueryData(options.queryKey, issue);
    get.mockRejectedValue({ code: 'NOT_FOUND' });
    const observer = new QueryObserver(queryClient, options);
    expect(observer.getCurrentResult().isFetchedAfterMount).toBe(false);
    const stop = observer.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(1_000);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0]?.[0]).toEqual({ id: issue.id });
    expect(observer.getCurrentResult()).toMatchObject({
      isError: true,
      isFetchedAfterMount: true,
      error: { code: 'NOT_FOUND' },
    });
    stop();
  });

  it('refreshes every card field within 15 seconds without a room subscription', async () => {
    get.mockResolvedValue(issue);
    const observer = new QueryObserver(queryClient, canvasIssueQuery(issue.id));
    const stop = observer.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(1);
    expect(observer.getCurrentResult().data).toEqual(issue);
    const changed = {
      ...issue,
      title: 'Updated issue',
      status: 'DONE' as const,
      priority: 'HIGH' as const,
      assigneeId: 'new-assignee',
      labels: [{ id: 'label', name: 'Release', color: '#123456' }],
      revision: 2,
    };
    get.mockResolvedValue(changed);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(get).toHaveBeenCalledTimes(2);
    expect(observer.getCurrentResult().data).toEqual(changed);
    stop();
  });

  it.each(['deletion', 'revocation'])(
    'reports %s on the next bounded refresh',
    async () => {
      get.mockResolvedValue(issue);
      const observer = new QueryObserver(
        queryClient,
        canvasIssueQuery(issue.id)
      );
      const stop = observer.subscribe(() => {});
      await vi.advanceTimersByTimeAsync(1);
      expect(observer.getCurrentResult().isSuccess).toBe(true);
      get.mockRejectedValue({ code: 'NOT_FOUND' });
      await vi.advanceTimersByTimeAsync(15_000);
      expect(get).toHaveBeenCalledTimes(2);
      expect(observer.getCurrentResult().isError).toBe(true);
      stop();
    }
  );

  it('responds to existing issue invalidation keys and forgets data after closing', async () => {
    get.mockResolvedValue(issue);
    const options = canvasIssueQuery(issue.id);
    const observer = new QueryObserver(queryClient, options);
    const stop = observer.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(1);
    get.mockResolvedValue({ ...issue, title: 'Live update', revision: 2 });
    await queryClient.invalidateQueries({ queryKey: orpc.issues.get.key() });
    expect(get).toHaveBeenCalledTimes(2);
    expect(observer.getCurrentResult().data?.title).toBe('Live update');
    stop();
    await vi.advanceTimersByTimeAsync(1);
    expect(queryClient.getQueryData(options.queryKey)).toBeUndefined();
    const reopened = new QueryObserver(queryClient, options);
    expect(reopened.getCurrentResult()).toMatchObject({
      data: undefined,
      isFetchedAfterMount: false,
    });
  });
});
