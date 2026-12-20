// @vitest-environment jsdom
import type { Issue } from '@conduit/contract';
import {
  QueryClient,
  QueryClientProvider,
  queryOptions,
} from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { NuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing';
import { use } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { IssueEmbedRenderer } from '@/components/editor/nodes/issue-embed-node';
import { canvasIssueQuery } from '@/services/canvases/queries';
import { invalidateIssues } from '@/services/issues/queries';

import { CanvasIssueEmbedRenderer } from '../canvas-issue-embed';

const { fetchIssue, session } = vi.hoisted(() => ({
  fetchIssue: vi.fn<(input: { id: string }) => Promise<Issue>>(),
  session: { userId: 'viewer-1' },
}));

vi.mock('next/navigation', () => ({ usePathname: () => '/channels/r1' }));
vi.mock('@/lib/orpc', async () => {
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  const client = { issues: { get: fetchIssue } };
  return { client, orpc: createTanstackQueryUtils(client) };
});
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

function renderEmbed(
  queryClient = new QueryClient(),
  onUrlUpdate?: (event: UrlUpdateEvent) => void
) {
  const tree = () => (
    <QueryClientProvider client={queryClient}>
      <NuqsTestingAdapter onUrlUpdate={onUrlUpdate}>
        <CanvasIssueEmbedRenderer>
          <Embed issueId="issue-42" />
        </CanvasIssueEmbedRenderer>
      </NuqsTestingAdapter>
    </QueryClientProvider>
  );
  const view = render(tree());
  return { queryClient, rerender: () => view.rerender(tree()) };
}

beforeEach(() => {
  session.userId = 'viewer-1';
  fetchIssue.mockReset();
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
