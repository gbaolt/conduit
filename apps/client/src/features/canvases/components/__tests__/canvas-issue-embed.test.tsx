// @vitest-environment jsdom
import type { Issue, IssueHitRow } from '@conduit/contract';
import {
  QueryClient,
  QueryClientProvider,
  queryOptions,
} from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { NuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing';
import { use, useEffect, useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { IssueEmbedRenderer } from '@/components/editor/blocks/nodes/issue-embed-node';
import { canvasIssueQuery } from '@/services/canvases/queries';
import { invalidateIssues } from '@/services/issues/queries';
import type * as liveModule from '@/services/messages/live';

import { CanvasIssueEmbedRenderer } from '../canvas-issue-embed';

const { fetchIssue, session, liveStream } = vi.hoisted(() => {
  const statusListeners = new Set<(status: liveModule.LiveStatus) => void>();
  const state = {
    status: 'offline' as liveModule.LiveStatus,
    spec: null as liveModule.LiveStreamSpec | null,
    onRows: null as ((rows: IssueHitRow[]) => void) | null,
    activeCount: 0,
    setStatus(next: liveModule.LiveStatus) {
      state.status = next;
      for (const listener of statusListeners) listener(next);
    },
    subscribeStatus(listener: (status: liveModule.LiveStatus) => void) {
      statusListeners.add(listener);
      return () => {
        statusListeners.delete(listener);
      };
    },
    reset() {
      state.status = 'offline';
      state.spec = null;
      state.onRows = null;
      state.activeCount = 0;
      statusListeners.clear();
    },
  };
  return {
    fetchIssue: vi.fn<(input: { id: string }) => Promise<Issue>>(),
    session: { userId: 'viewer-1' },
    liveStream: state,
  };
});

vi.mock('next/navigation', () => ({ usePathname: () => '/channels/r1' }));
vi.mock('@/lib/orpc', async () => {
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  const client = { issues: { get: fetchIssue }, profiles: {} };
  return { client, orpc: createTanstackQueryUtils(client) };
});
vi.mock('@/services/messages/live', () => ({
  utcTimestamp: (value: string) =>
    new Date(`${value.replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1')}Z`),
  useLiveRows: (
    spec: liveModule.LiveStreamSpec | null,
    _schema: unknown,
    onRows: (rows: IssueHitRow[]) => void
  ) => {
    const [status, setStatus] = useState<liveModule.LiveStatus>(
      () => liveStream.status
    );
    liveStream.spec = spec;
    liveStream.onRows = onRows;
    useEffect(() => {
      liveStream.activeCount += 1;
      const stop = liveStream.subscribeStatus(setStatus);
      return () => {
        liveStream.activeCount -= 1;
        stop();
      };
    }, []);
    return status;
  },
}));
vi.mock('@/services/auth/queries', () => ({
  sessionQuery: queryOptions({
    queryKey: ['session'],
    queryFn: async () => ({ user: { id: session.userId } }),
  }),
}));
vi.mock('@/features/messages/hooks/use-authors', () => ({
  useAuthors: () => ({
    authorOf: (id: string) =>
      id === 'u-maya' ? { name: 'Maya Chen', image: null } : null,
    names: new Map(),
  }),
}));

const issue: Issue = {
  id: 'issue-42',
  roomId: 'r1',
  number: 42,
  key: 'ENG-42',
  title: 'Ship the invite flow',
  description: '',
  status: 'IN_PROGRESS',
  priority: 'NONE',
  assigneeId: 'u-maya',
  dueDate: null,
  labels: [],
  creatorId: 'u-leo',
  rootId: 'm1',
  sourceMessageId: null,
  revision: 3,
  createdAt: new Date('2026-12-01'),
  updatedAt: new Date('2026-12-02'),
} as Issue;

function Embed({ issueId }: { issueId: string }) {
  return <>{use(IssueEmbedRenderer)(issueId)}</>;
}

function renderEmbeds(
  issueIds: string[],
  queryClient = new QueryClient(),
  onUrlUpdate?: (event: UrlUpdateEvent) => void
) {
  const tree = () => (
    <QueryClientProvider client={queryClient}>
      <NuqsTestingAdapter onUrlUpdate={onUrlUpdate}>
        <CanvasIssueEmbedRenderer>
          {issueIds.map((issueId, index) => (
            <Embed key={`${issueId}-${index}`} issueId={issueId} />
          ))}
        </CanvasIssueEmbedRenderer>
      </NuqsTestingAdapter>
    </QueryClientProvider>
  );
  const view = render(tree());
  return { queryClient, rerender: () => view.rerender(tree()) };
}

function renderEmbed(
  queryClient = new QueryClient(),
  onUrlUpdate?: (event: UrlUpdateEvent) => void
) {
  return renderEmbeds(['issue-42'], queryClient, onUrlUpdate);
}

beforeEach(() => {
  session.userId = 'viewer-1';
  fetchIssue.mockReset();
  liveStream.reset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('shows the live key, title, status and assignee, and opens the issue by its key', async () => {
  fetchIssue.mockResolvedValue(issue);
  const onUrlUpdate = vi.fn<(event: UrlUpdateEvent) => void>();
  const agent = createAgent();
  const { queryClient } = renderEmbed(undefined, onUrlUpdate);

  const card = await screen.findByRole('group', {
    name: 'Issue ENG-42: Ship the invite flow',
  });
  expect(card.textContent).toContain('In progress');
  expect(card.textContent).toContain('Maya Chen');

  fetchIssue.mockResolvedValue({ ...issue, status: 'DONE', revision: 4 });
  await act(() =>
    queryClient.invalidateQueries({
      queryKey: canvasIssueQuery('issue-42').queryKey,
    })
  );
  expect(
    (await screen.findByRole('group', { name: /ENG-42/ })).textContent
  ).toContain('Done');

  const result = await agent.act({
    steps: [{ ref: 'Open ENG-42', action: 'press' }],
  });
  expect(result.ok, result.error?.message).toBe(true);
  const params = onUrlUpdate.mock.calls.at(-1)![0].searchParams;
  expect(params.get('tab')).toBe('issues');
  expect(params.get('issue')).toBe('ENG-42');
});

it('reads a missing, deleted or unreadable issue as Issue unavailable, with nothing of the issue', async () => {
  fetchIssue.mockRejectedValue(new Error('NOT_FOUND'));
  renderEmbed();

  expect(await screen.findByText('Issue unavailable')).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/ENG-42|Ship the invite flow/);
  expect(document.querySelector('a')).toBeNull();
});

it('hides the card and clears cached issue data immediately once a refresh finds the viewer lost access', async () => {
  fetchIssue.mockResolvedValue(issue);
  const { queryClient } = renderEmbed();
  const { queryKey } = canvasIssueQuery('issue-42');
  await screen.findByRole('group', { name: /ENG-42/ });
  expect(queryClient.getQueryData(queryKey)).toEqual(issue);

  fetchIssue.mockRejectedValue(new Error('NOT_FOUND'));
  await act(() => queryClient.invalidateQueries({ queryKey }));

  expect(await screen.findByText('Issue unavailable')).toBeTruthy();
  expect(queryClient.getQueryData(queryKey)).toBeNull();
  expect(document.body.textContent).not.toMatch(/ENG-42|Ship the invite flow/);
});

it('never flashes a copy cached for another viewer before its own check answers', async () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData(canvasIssueQuery('issue-42').queryKey, issue);
  fetchIssue.mockReturnValue(new Promise(() => {}));
  renderEmbed(queryClient);

  expect(
    await screen.findByRole('status', { name: 'Loading issue' })
  ).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/ENG-42|Ship the invite flow/);
});

it('checks again when the viewer changes, and shows nothing of the earlier answer meanwhile', async () => {
  fetchIssue.mockResolvedValue(issue);
  const { queryClient, rerender } = renderEmbed();
  await screen.findByRole('group', { name: /ENG-42/ });

  fetchIssue.mockReturnValue(new Promise(() => {}));
  session.userId = 'viewer-2';
  await act(() => queryClient.invalidateQueries({ queryKey: ['session'] }));
  rerender();

  expect(
    await screen.findByRole('status', { name: 'Loading issue' })
  ).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/ENG-42|Ship the invite flow/);
});

it('makes zero requests while hidden and fetches fresh data without flashing stale content when visible again', async () => {
  let notify: ((entries: IntersectionObserverEntry[]) => void) | null = null;
  class StubIntersectionObserver {
    constructor(callback: (entries: IntersectionObserverEntry[]) => void) {
      notify = callback;
    }
    observe() {}
    disconnect() {}
  }
  vi.stubGlobal('IntersectionObserver', StubIntersectionObserver);
  vi.useFakeTimers();

  fetchIssue.mockResolvedValue(issue);
  const { queryClient } = renderEmbed();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(fetchIssue).toHaveBeenCalledTimes(0);

  act(() => {
    notify?.([{ isIntersecting: false } as IntersectionObserverEntry]);
  });
  await act(async () => {
    window.dispatchEvent(new Event('visibilitychange'));
    await invalidateIssues(queryClient);
    await vi.advanceTimersByTimeAsync(120_000);
  });
  expect(fetchIssue).toHaveBeenCalledTimes(0);

  act(() => {
    notify?.([{ isIntersecting: true } as IntersectionObserverEntry]);
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(fetchIssue).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('group', { name: /ENG-42/ })).toBeTruthy();

  await act(async () => {
    await vi.advanceTimersByTimeAsync(60_000);
  });
  expect(fetchIssue).toHaveBeenCalledTimes(2);

  act(() => {
    notify?.([{ isIntersecting: false } as IntersectionObserverEntry]);
  });
  await act(async () => {
    window.dispatchEvent(new Event('visibilitychange'));
    await invalidateIssues(queryClient);
    await vi.advanceTimersByTimeAsync(120_000);
  });
  expect(fetchIssue).toHaveBeenCalledTimes(2);

  let resolveFresh!: (value: Issue) => void;
  fetchIssue.mockReturnValueOnce(
    new Promise<Issue>((resolve) => {
      resolveFresh = resolve;
    })
  );
  act(() => {
    notify?.([{ isIntersecting: true } as IntersectionObserverEntry]);
  });
  expect(fetchIssue).toHaveBeenCalledTimes(3);
  expect(screen.getByRole('status', { name: 'Loading issue' })).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/ENG-42|Ship the invite flow/);

  await act(async () => {
    resolveFresh({ ...issue, title: 'Refreshed title', revision: 4 });
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(
    screen.getByRole('group', { name: 'Issue ENG-42: Refreshed title' })
  ).toBeTruthy();
});

it('preserves measured card height on the loading placeholder when scrolling offscreen and back onscreen', async () => {
  let notify: ((entries: IntersectionObserverEntry[]) => void) | null = null;
  let observed: Element | null = null;
  class StubIntersectionObserver {
    constructor(callback: (entries: IntersectionObserverEntry[]) => void) {
      notify = callback;
    }
    observe(element: Element) {
      observed = element;
    }
    disconnect() {}
  }
  vi.stubGlobal('IntersectionObserver', StubIntersectionObserver);

  fetchIssue.mockResolvedValue(issue);
  renderEmbed();

  await vi.waitFor(() => {
    expect(observed).not.toBeNull();
  });

  const initialCard = screen
    .getByRole('status', { name: 'Loading issue' })
    .closest<HTMLElement>('[data-slot="card"]');
  expect(initialCard?.className).toContain('min-h-28');
  expect(initialCard?.style.minHeight).toBe('');

  act(() => {
    notify?.([{ isIntersecting: true } as IntersectionObserverEntry]);
  });
  await screen.findByRole('group', { name: /ENG-42/ });

  Object.defineProperty(observed!, 'offsetHeight', {
    configurable: true,
    value: 148,
  });

  act(() => {
    notify?.([{ isIntersecting: false } as IntersectionObserverEntry]);
  });
  const offscreenCard = screen
    .getByRole('status', { name: 'Loading issue' })
    .closest<HTMLElement>('[data-slot="card"]');
  expect(offscreenCard?.style.minHeight).toBe('148px');

  let resolveFresh!: (value: Issue) => void;
  fetchIssue.mockReturnValueOnce(
    new Promise<Issue>((resolve) => {
      resolveFresh = resolve;
    })
  );
  act(() => {
    notify?.([{ isIntersecting: true } as IntersectionObserverEntry]);
  });
  const refetchingCard = screen
    .getByRole('status', { name: 'Loading issue' })
    .closest<HTMLElement>('[data-slot="card"]');
  expect(refetchingCard?.style.minHeight).toBe('148px');

  await act(async () => {
    resolveFresh(issue);
  });
  const loadedCard = await screen.findByRole('group', { name: /ENG-42/ });
  expect(loadedCard.style.minHeight).toBe('');
});

function makeIssue(id: string, number: number, title: string): Issue {
  return {
    ...issue,
    id,
    number,
    key: `ENG-${number}`,
    title,
  };
}

it('subscribes visible embeds to one deduplicated sorted issueHits stream and excludes offscreen embeds', async () => {
  const callbacks: ((entries: IntersectionObserverEntry[]) => void)[] = [];
  class StubIntersectionObserver {
    constructor(callback: (entries: IntersectionObserverEntry[]) => void) {
      callbacks.push(callback);
    }
    observe() {}
    disconnect() {}
  }
  vi.stubGlobal('IntersectionObserver', StubIntersectionObserver);
  liveStream.status = 'live';

  const issueA = makeIssue('issue-a', 1, 'Alpha');
  const issueB = makeIssue('issue-b', 2, 'Beta');
  fetchIssue.mockImplementation(async ({ id }) =>
    id === 'issue-a' ? issueA : issueB
  );

  renderEmbeds(['issue-b', 'issue-a', 'issue-b', 'issue-offscreen']);
  await vi.waitFor(() => {
    expect(callbacks).toHaveLength(4);
  });
  expect(liveStream.activeCount).toBe(1);
  expect(liveStream.spec).toBeNull();
  expect(fetchIssue).toHaveBeenCalledTimes(0);

  act(() => {
    callbacks[0]!([{ isIntersecting: true } as IntersectionObserverEntry]);
    callbacks[1]!([{ isIntersecting: true } as IntersectionObserverEntry]);
    callbacks[2]!([{ isIntersecting: true } as IntersectionObserverEntry]);
    callbacks[3]!([{ isIntersecting: false } as IntersectionObserverEntry]);
  });

  await screen.findByRole('group', { name: 'Issue ENG-1: Alpha' });
  expect(liveStream.activeCount).toBe(1);
  expect(liveStream.spec).toEqual({
    kind: 'issueHits',
    issueIds: ['issue-a', 'issue-b'],
  });
  expect(fetchIssue.mock.calls.map(([input]) => input.id)).not.toContain(
    'issue-offscreen'
  );
});

it('revokes immediately on issueHits drop, clears QueryCache to null, and makes zero issues.get calls', async () => {
  liveStream.status = 'live';
  fetchIssue.mockResolvedValue(issue);
  const { queryClient } = renderEmbed();
  const { queryKey } = canvasIssueQuery('issue-42');

  await screen.findByRole('group', { name: /ENG-42/ });
  expect(fetchIssue).toHaveBeenCalledTimes(1);

  act(() => {
    liveStream.onRows?.([
      { id: 'issue-42', updatedAt: '2026-12-02 00:00:00.000' },
    ]);
  });
  expect(fetchIssue).toHaveBeenCalledTimes(1);

  act(() => {
    liveStream.onRows?.([]);
  });

  expect(screen.getByText('Issue unavailable')).toBeTruthy();
  expect(queryClient.getQueryData(queryKey)).toBeNull();
  expect(fetchIssue).toHaveBeenCalledTimes(1);
  expect(document.body.textContent).not.toMatch(/ENG-42|Ship the invite flow/);
});

it('invalidates only the changed issue when updatedAt changes, leaving sibling embeds untouched', async () => {
  liveStream.status = 'live';
  const issueA = makeIssue('issue-a', 1, 'Alpha');
  const issueB = makeIssue('issue-b', 2, 'Beta');
  let titleA = 'Alpha';
  fetchIssue.mockImplementation(async ({ id }) =>
    id === 'issue-a' ? { ...issueA, title: titleA } : issueB
  );

  renderEmbeds(['issue-a', 'issue-b']);
  await screen.findByRole('group', { name: 'Issue ENG-1: Alpha' });
  await screen.findByRole('group', { name: 'Issue ENG-2: Beta' });
  expect(fetchIssue).toHaveBeenCalledTimes(2);

  act(() => {
    liveStream.onRows?.([
      { id: 'issue-a', updatedAt: '2026-12-02 00:00:00.000' },
      { id: 'issue-b', updatedAt: '2026-12-02 00:00:00.000' },
    ]);
  });
  expect(fetchIssue).toHaveBeenCalledTimes(2);

  titleA = 'Alpha updated';
  act(() => {
    liveStream.onRows?.([
      { id: 'issue-a', updatedAt: '2026-12-02 00:05:00.000' },
      { id: 'issue-b', updatedAt: '2026-12-02 00:00:00.000' },
    ]);
  });

  await screen.findByRole('group', { name: 'Issue ENG-1: Alpha updated' });
  expect(fetchIssue).toHaveBeenCalledTimes(3);
  expect(fetchIssue).toHaveBeenLastCalledWith(
    { id: 'issue-a' },
    expect.anything()
  );
});

it('fetches fresh data and restores the card when an issueId reappears in issueHits', async () => {
  liveStream.status = 'live';
  fetchIssue.mockResolvedValue(issue);
  renderEmbed();

  await screen.findByRole('group', { name: /ENG-42/ });
  act(() => {
    liveStream.onRows?.([]);
  });
  expect(screen.getByText('Issue unavailable')).toBeTruthy();
  expect(fetchIssue).toHaveBeenCalledTimes(1);

  fetchIssue.mockResolvedValue({ ...issue, title: 'Restored issue' });
  act(() => {
    liveStream.onRows?.([
      { id: 'issue-42', updatedAt: '2026-12-02 00:10:00.000' },
    ]);
  });

  expect(
    await screen.findByRole('group', { name: 'Issue ENG-42: Restored issue' })
  ).toBeTruthy();
  expect(fetchIssue).toHaveBeenCalledTimes(2);
});

it('does not flash Issue unavailable for a newly visible embed while issueHits is resubscribing', async () => {
  const callbacks: ((entries: IntersectionObserverEntry[]) => void)[] = [];
  class StubIntersectionObserver {
    constructor(callback: (entries: IntersectionObserverEntry[]) => void) {
      callbacks.push(callback);
    }
    observe() {}
    disconnect() {}
  }
  vi.stubGlobal('IntersectionObserver', StubIntersectionObserver);
  vi.useFakeTimers();
  liveStream.status = 'live';

  const issueA = makeIssue('issue-a', 1, 'Alpha');
  const issueB = makeIssue('issue-b', 2, 'Beta');
  fetchIssue.mockImplementation(async ({ id }) =>
    id === 'issue-a' ? issueA : issueB
  );

  renderEmbeds(['issue-a', 'issue-b']);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });

  act(() => {
    callbacks[0]!([{ isIntersecting: true } as IntersectionObserverEntry]);
    callbacks[1]!([{ isIntersecting: false } as IntersectionObserverEntry]);
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(
    screen.getByRole('group', { name: 'Issue ENG-1: Alpha' })
  ).toBeTruthy();
  expect(liveStream.spec).toEqual({ kind: 'issueHits', issueIds: ['issue-a'] });

  // Scroll second embed into view; before the 150ms debounce and resubscribe snapshot, it must never flash unavailable.
  act(() => {
    callbacks[1]!([{ isIntersecting: true } as IntersectionObserverEntry]);
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(screen.getByRole('group', { name: 'Issue ENG-2: Beta' })).toBeTruthy();

  // An in-flight snapshot for the old ['issue-a'] subscription must not revoke 'issue-b'.
  act(() => {
    liveStream.onRows?.([
      { id: 'issue-a', updatedAt: '2026-12-02 00:00:00.000' },
    ]);
  });
  expect(screen.getByRole('group', { name: 'Issue ENG-2: Beta' })).toBeTruthy();
  expect(screen.queryByText('Issue unavailable')).toBeNull();

  // After debounce, issueHits resubscribes with both IDs; still no unavailable flash before snapshot arrives.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(150);
  });
  expect(liveStream.spec).toEqual({
    kind: 'issueHits',
    issueIds: ['issue-a', 'issue-b'],
  });
  expect(screen.getByRole('group', { name: 'Issue ENG-2: Beta' })).toBeTruthy();
  expect(screen.queryByText('Issue unavailable')).toBeNull();
});

it('skips 60s polling while live, and falls back to 60s polling and window.focus revalidation when offline', async () => {
  vi.useFakeTimers();
  liveStream.status = 'live';
  fetchIssue.mockResolvedValue(issue);
  renderEmbed();

  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(screen.getByRole('group', { name: /ENG-42/ })).toBeTruthy();
  expect(fetchIssue).toHaveBeenCalledTimes(1);

  await act(async () => {
    await vi.advanceTimersByTimeAsync(120_000);
  });
  expect(fetchIssue).toHaveBeenCalledTimes(1);

  // Switch offline: window.focus revalidates immediately and 60s fallback polling resumes.
  act(() => {
    liveStream.setStatus('offline');
  });
  await act(async () => {
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(fetchIssue).toHaveBeenCalledTimes(2);

  await act(async () => {
    await vi.advanceTimersByTimeAsync(60_000);
  });
  expect(fetchIssue).toHaveBeenCalledTimes(3);
});

it('resets tracked live revocation state when switching viewerId and never flashes the previous viewer card', async () => {
  liveStream.status = 'live';
  fetchIssue.mockResolvedValue(issue);
  const { queryClient, rerender } = renderEmbed();

  await screen.findByRole('group', { name: /ENG-42/ });
  act(() => {
    liveStream.onRows?.([]);
  });
  expect(screen.getByText('Issue unavailable')).toBeTruthy();

  let resolveViewer2!: (value: Issue) => void;
  fetchIssue.mockReturnValueOnce(
    new Promise<Issue>((resolve) => {
      resolveViewer2 = resolve;
    })
  );
  session.userId = 'viewer-2';
  await act(() => queryClient.invalidateQueries({ queryKey: ['session'] }));
  rerender();

  // Revocation from viewer-1 must be cleared so viewer-2 fetches fresh and shows loading (never viewer-1's card).
  expect(
    await screen.findByRole('status', { name: 'Loading issue' })
  ).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/ENG-42|Ship the invite flow/);
  expect(fetchIssue).toHaveBeenCalledTimes(2);

  await act(async () => {
    resolveViewer2({ ...issue, title: 'Viewer 2 issue' });
  });
  expect(
    await screen.findByRole('group', { name: 'Issue ENG-42: Viewer 2 issue' })
  ).toBeTruthy();
});
