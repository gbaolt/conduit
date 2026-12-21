// @vitest-environment jsdom
import type { Issue } from '@conduit/contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { NuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { issue } from '../../issues-tab/__tests__/fixtures';
import { WorkspaceIssues } from '../workspace-issues';

type Filters = { status?: string; query?: string } | undefined;

const state = vi.hoisted(() => ({
  views: { assigned: [], created: [], unassigned: [] } as Record<
    string,
    Issue[]
  >,
  failing: false,
  calls: [] as { scope: string; filters: Filters }[],
}));
const push = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => '/issues',
}));
vi.mock('@/services/issues/queries', () => ({
  workspaceIssuesQuery: (scope: string, filters?: Filters) => ({
    queryKey: ['issues', scope, filters ?? null],
    queryFn: async () => {
      state.calls.push({ scope, filters });
      if (state.failing) throw new Error('offline');
      const issues = (state.views[scope] ?? []).filter(
        (each) =>
          (!filters?.status || each.status === filters.status) &&
          (!filters?.query ||
            each.title.toLowerCase().includes(filters.query.toLowerCase()))
      );
      return { issues, nextCursor: null };
    },
    initialPageParam: undefined,
    getNextPageParam: () => undefined,
  }),
  flattenIssues: (data?: { pages: { issues: unknown[] }[] }) =>
    data?.pages.flatMap((page) => page.issues) ?? [],
}));
vi.mock('@/services/workspaces/queries', () => ({
  membersQuery: {
    queryKey: ['members'],
    queryFn: async () => [
      { userId: 'user-2', name: 'Maya Chen', image: null, status: 'active' },
    ],
  },
}));
vi.mock('../../issues-tab/use-issue-member', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useIssueMember: () => undefined,
}));
vi.mock('../../dialogs/issue-composer-dialog', () => ({
  IssueComposerDialog: ({ open, roomId }: { open: boolean; roomId?: string }) =>
    open && (
      <div role="dialog" aria-label="New issue">
        {roomId ?? 'no room'}
      </div>
    ),
}));

beforeEach(() => {
  push.mockReset();
  state.failing = false;
  state.calls = [];
  Element.prototype.scrollIntoView ??= () => {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  state.views = {
    assigned: [issue({ id: 'a', key: 'ENG-1', title: 'Fix login' })],
    created: [
      issue({ id: 'c', key: 'OPS-4', title: 'Rotate keys', roomId: 'ops' }),
      issue({
        id: 'd',
        key: 'OPS-5',
        title: 'Ship docs',
        roomId: 'ops',
        status: 'DONE',
      }),
    ],
    unassigned: [
      issue({ id: 'u', key: 'ENG-9', title: 'Triage', assigneeId: null }),
    ],
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderPage(search = '') {
  const onUrlUpdate = vi.fn<(event: UrlUpdateEvent) => void>();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <NuqsTestingAdapter
        hasMemory
        searchParams={search}
        onUrlUpdate={onUrlUpdate}
      >
        <WorkspaceIssues />
      </NuqsTestingAdapter>
    </QueryClientProvider>
  );
  return { client, onUrlUpdate };
}

it('opens on My issues and switches to Created by me and Unassigned', async () => {
  const { onUrlUpdate } = renderPage();

  expect(
    screen.getByRole('tab', { name: 'My issues' }).getAttribute('aria-selected')
  ).toBe('true');
  expect(await screen.findByText('Fix login')).toBeTruthy();

  const agent = createAgent();
  const created = await agent.act({
    steps: [{ ref: 'Created by me', action: 'press' }],
  });
  expect(created.ok, created.error?.message).toBe(true);
  expect(await screen.findByText('Rotate keys')).toBeTruthy();
  expect(onUrlUpdate.mock.lastCall?.[0].queryString).toBe('?view=created');

  const unassigned = await agent.act({
    steps: [{ ref: 'Unassigned', action: 'press' }],
  });
  expect(unassigned.ok, unassigned.error?.message).toBe(true);
  expect(await screen.findByText('Triage')).toBeTruthy();
  expect(screen.queryByText('Rotate keys')).toBeNull();
});

it('reads the view from the URL', async () => {
  renderPage('?view=unassigned');

  expect(await screen.findByText('Triage')).toBeTruthy();
});

it('shows the error state, not the empty state, when loading fails', async () => {
  state.failing = true;
  state.views.assigned = [];
  renderPage();

  expect(await screen.findByText('Could not load issues')).toBeTruthy();
  expect(screen.queryByText('No issues assigned to you')).toBeNull();
});

it('keeps loaded rows visible when a refetch fails', async () => {
  const { client } = renderPage();
  expect(await screen.findByText('Fix login')).toBeTruthy();

  state.failing = true;
  await act(() => client.refetchQueries({ queryKey: ['issues'] }));

  expect(screen.getByText('Fix login')).toBeTruthy();
  expect(screen.queryByText('Could not load issues')).toBeNull();
});

it('links the active tab and its tab panel with aria-controls and aria-labelledby', async () => {
  renderPage();
  expect(await screen.findByText('Fix login')).toBeTruthy();

  const tab = screen.getByRole('tab', { name: 'My issues' });
  const panel = screen.getByRole('tabpanel');
  expect(tab.getAttribute('aria-controls')).toBe(panel.id);
  expect(panel.getAttribute('aria-labelledby')).toBe(tab.id);
  expect(within(panel).getByText('Fix login')).toBeTruthy();
});

it('shows the empty state for a view with no issues', async () => {
  state.views.created = [];
  renderPage('?view=created');

  expect(
    await screen.findByText('You have not created any issues')
  ).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('opens a row in its channel Issues tab', async () => {
  renderPage('?view=created');

  (
    await screen.findByRole('button', { name: 'Open OPS-4 Rotate keys' })
  ).click();

  expect(push).toHaveBeenCalledWith('/channels/ops?tab=issues&issue=OPS-4');
});

it('New issue opens the composer without a fixed channel', async () => {
  renderPage();

  screen.getByRole('button', { name: 'New issue' }).click();

  const dialog = await screen.findByRole('dialog', { name: 'New issue' });
  expect(dialog.textContent).toBe('no room');
});

const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 20)));
const lastUrl = (onUrlUpdate: { mock: { lastCall?: [UrlUpdateEvent] } }) =>
  onUrlUpdate.mock.lastCall?.[0].searchParams;
const filteredCalls = () =>
  state.calls.filter((call) => call.filters).map((call) => call.filters);

it('applies a Status filter from the Filter menu without clobbering ?view=', async () => {
  const { onUrlUpdate } = renderPage('?view=created');
  expect(await screen.findByText('Ship docs')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
  await settle();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Status' }));
  await settle();
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'Done' }));
  await settle();

  await waitFor(() => expect(screen.queryByText('Rotate keys')).toBeNull());
  expect(screen.getByText('Ship docs')).toBeTruthy();
  expect(filteredCalls()).toContainEqual({ status: 'DONE' });
  expect(state.calls.at(-1)?.scope).toBe('created');
  expect(
    screen.getByRole('button', { name: 'Remove Status filter: Done' })
  ).toBeTruthy();
  const params = lastUrl(onUrlUpdate);
  expect(params?.get('status')).toBe('DONE');
  expect(params?.get('view')).toBe('created');
});

it('opens the search from its icon, sends the query, and Clear search folds it back', async () => {
  const { onUrlUpdate } = renderPage('?view=created');
  expect(await screen.findByText('Rotate keys')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Search issues' }));
  const field = screen.getByRole('searchbox', { name: 'Search issues' });
  expect(document.activeElement).toBe(field);

  fireEvent.change(field, { target: { value: 'ship' } });
  // The search debounce runs on the real clock, so a loaded runner gets more than the default 1 s.
  await waitFor(() => expect(lastUrl(onUrlUpdate)?.get('q')).toBe('ship'), {
    timeout: 3000,
  });
  await waitFor(() => expect(screen.queryByText('Rotate keys')).toBeNull());
  expect(screen.getByText('Ship docs')).toBeTruthy();
  expect(filteredCalls()).toContainEqual({ query: 'ship' });
  expect(lastUrl(onUrlUpdate)?.get('view')).toBe('created');

  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
  await settle();
  expect(lastUrl(onUrlUpdate)?.get('q')).toBeNull();
  expect(screen.queryByRole('searchbox')).toBeNull();
  expect(screen.getByRole('button', { name: 'Search issues' })).toBeTruthy();
  expect(await screen.findByText('Rotate keys')).toBeTruthy();
});

it('Escape clears the search and returns focus to the search icon', async () => {
  const { onUrlUpdate } = renderPage('?q=fix');
  expect(await screen.findByText('Fix login')).toBeTruthy();
  expect(filteredCalls()).toContainEqual({ query: 'fix' });

  const field = screen.getByRole('searchbox', { name: 'Search issues' });
  expect((field as HTMLInputElement).value).toBe('fix');
  fireEvent.keyDown(field, { key: 'Escape' });
  await settle();

  expect(lastUrl(onUrlUpdate)?.get('q')).toBeNull();
  expect(screen.queryByRole('searchbox')).toBeNull();
  expect(document.activeElement).toBe(
    screen.getByRole('button', { name: 'Search issues' })
  );
});

it('combines the filters and the search in one request', async () => {
  renderPage('?view=created&status=DONE&q=ship');

  expect(await screen.findByText('Ship docs')).toBeTruthy();
  expect(filteredCalls()).toContainEqual({ status: 'DONE', query: 'ship' });
  // The search applies with the filter from the first request, never after it.
  expect(filteredCalls()).not.toContainEqual({ status: 'DONE' });
});

it('shows the filtered empty state when nothing matches, and Clear filters resets filters and search', async () => {
  const { onUrlUpdate } = renderPage('?view=created&status=TODO&q=nothing');

  expect(await screen.findByText('No matching issues')).toBeTruthy();
  expect(screen.queryByText('You have not created any issues')).toBeNull();

  const empty = screen
    .getByText('No matching issues')
    .closest('[data-slot="empty"]');
  fireEvent.click(
    within(empty as HTMLElement).getByRole('button', { name: 'Clear filters' })
  );
  await settle();

  const params = lastUrl(onUrlUpdate);
  expect(params?.get('status')).toBeNull();
  expect(params?.get('q')).toBeNull();
  expect(params?.get('view')).toBe('created');
  expect(await screen.findByText('Rotate keys')).toBeTruthy();
  expect(screen.getByText('Ship docs')).toBeTruthy();
});

it('folds the search back to its icon when Clear filters empties it', async () => {
  const { onUrlUpdate } = renderPage('?view=created');
  expect(await screen.findByText('Rotate keys')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Search issues' }));
  const field = screen.getByRole('searchbox', { name: 'Search issues' });
  fireEvent.change(field, { target: { value: 'nothing' } });
  expect(
    await screen.findByText('No matching issues', undefined, { timeout: 3000 })
  ).toBeTruthy();

  // A click on Clear filters moves focus off the field first.
  fireEvent.blur(field);
  expect(screen.getByRole('searchbox', { name: 'Search issues' })).toBeTruthy();
  const empty = screen
    .getByText('No matching issues')
    .closest('[data-slot="empty"]');
  fireEvent.click(
    within(empty as HTMLElement).getByRole('button', { name: 'Clear filters' })
  );
  await settle();

  expect(lastUrl(onUrlUpdate)?.get('q')).toBeNull();
  expect(screen.queryByRole('searchbox')).toBeNull();
  expect(screen.getByRole('button', { name: 'Search issues' })).toBeTruthy();
});

it('shows the keyboard shortcut hints', async () => {
  renderPage();
  expect(await screen.findByText('Fix login')).toBeTruthy();

  for (const label of ['Move', 'Status', 'Priority', 'Assignee', 'Labels'])
    expect(screen.getByText(label)).toBeTruthy();
  for (const key of ['J', 'K', 'S', 'P', 'A', 'L'])
    expect(screen.getByText(key, { selector: 'kbd' })).toBeTruthy();
});

it('scrolls overflowing view tabs with left and right chevrons', async () => {
  const scrollBy = vi.fn();
  renderPage();
  expect(await screen.findByText('Fix login')).toBeTruthy();

  const tablist = screen.getByRole('tablist', { name: 'Issue views' });
  const viewport = tablist.parentElement as HTMLElement;
  const strip = viewport.parentElement as HTMLElement;
  const left = screen.getByRole('button', { name: 'Scroll tabs left' });
  const right = screen.getByRole('button', { name: 'Scroll tabs right' });

  let scrollLeft = 0;
  Object.defineProperty(viewport, 'clientWidth', {
    configurable: true,
    value: 200,
  });
  Object.defineProperty(viewport, 'scrollWidth', {
    configurable: true,
    value: 360,
  });
  Object.defineProperty(viewport, 'scrollLeft', {
    configurable: true,
    get: () => scrollLeft,
    set: (value: number) => {
      scrollLeft = value;
    },
  });
  viewport.scrollBy = scrollBy;

  fireEvent.scroll(viewport);
  expect(strip.dataset.overflowStart).toBe('false');
  expect(strip.dataset.overflowEnd).toBe('true');

  fireEvent.click(right);
  expect(scrollBy).toHaveBeenCalledWith({ left: 150, behavior: 'auto' });

  scrollLeft = 160;
  fireEvent.scroll(viewport);
  expect(strip.dataset.overflowStart).toBe('true');
  expect(strip.dataset.overflowEnd).toBe('false');

  fireEvent.click(left);
  expect(scrollBy).toHaveBeenCalledWith({ left: -150, behavior: 'auto' });
});
