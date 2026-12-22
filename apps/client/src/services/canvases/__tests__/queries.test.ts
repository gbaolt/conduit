// @vitest-environment jsdom
import { IssueFieldsSchema, IssueSchema } from '@conduit/contract';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { client } from '@/lib/orpc';
import {
  invalidateIssues,
  issueQuery,
  patchCachedIssue,
} from '@/services/issues/queries';

import { canvasIssueQuery } from '../queries';

vi.mock('@/lib/orpc', async () => {
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  const client = { issues: { get: vi.fn(), list: vi.fn() }, profiles: {} };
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
  it('revalidates a cached issue on mount and clears cached data on a failed access check without retrying', async () => {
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
      data: null,
      isFetchedAfterMount: true,
    });
    expect(queryClient.getQueryData(options.queryKey)).toBeNull();
    stop();
  });

  it('refreshes every card field within 60 seconds without a room subscription', async () => {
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
    await vi.advanceTimersByTimeAsync(60_000);
    expect(get).toHaveBeenCalledTimes(2);
    expect(observer.getCurrentResult().data).toEqual(changed);
    stop();
  });

  it.each(['deletion', 'revocation'])(
    'clears cached data to null on %s on the next bounded refresh while mounted',
    async () => {
      get.mockResolvedValue(issue);
      const options = canvasIssueQuery(issue.id);
      const observer = new QueryObserver(queryClient, options);
      const stop = observer.subscribe(() => {});
      await vi.advanceTimersByTimeAsync(1);
      expect(observer.getCurrentResult().data).toEqual(issue);
      expect(queryClient.getQueryData(options.queryKey)).toEqual(issue);
      get.mockRejectedValue({ code: 'NOT_FOUND' });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(get).toHaveBeenCalledTimes(2);
      expect(observer.getCurrentResult().data).toBeNull();
      expect(queryClient.getQueryData(options.queryKey)).toBeNull();
      stop();
    }
  );

  it('responds to invalidateIssues and forgets data after closing', async () => {
    get.mockResolvedValue(issue);
    const options = canvasIssueQuery(issue.id);
    const observer = new QueryObserver(queryClient, options);
    const stop = observer.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(1);
    get.mockResolvedValue({ ...issue, title: 'Live update', revision: 2 });
    await invalidateIssues(queryClient);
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

  it('does not collide with patchCachedIssue optimistic updates when cached before issueQuery', () => {
    queryClient.setQueryData(canvasIssueQuery(issue.id).queryKey, issue);
    queryClient.setQueryData(issueQuery(issue.key).queryKey, issue);

    patchCachedIssue(queryClient, issue.id, { title: 'Edited title' });
    patchCachedIssue(queryClient, issue.id, { status: 'DONE' });

    expect(
      queryClient.getQueryData(issueQuery(issue.key).queryKey)
    ).toMatchObject({
      title: 'Edited title',
      status: 'DONE',
    });
  });

  it('disables background polling when poll is false', async () => {
    get.mockResolvedValue(issue);
    const observer = new QueryObserver(
      queryClient,
      canvasIssueQuery(issue.id, { poll: false })
    );
    const stop = observer.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(1);
    expect(get).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(120_000);
    expect(get).toHaveBeenCalledTimes(1);
    stop();
  });

  it('skips fetching on mount and invalidation when enabled is false', async () => {
    get.mockResolvedValue(issue);
    const observer = new QueryObserver(
      queryClient,
      canvasIssueQuery(issue.id, { enabled: false })
    );
    const stop = observer.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(120_000);
    await invalidateIssues(queryClient);
    expect(get).not.toHaveBeenCalled();
    stop();
  });
});
