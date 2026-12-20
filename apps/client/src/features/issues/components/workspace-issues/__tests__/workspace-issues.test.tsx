// @vitest-environment jsdom
import type { Issue } from '@conduit/contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { NuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { issue } from '../../issues-tab/__tests__/fixtures';
import { WorkspaceIssues } from '../workspace-issues';

const state = vi.hoisted(() => ({
  views: { assigned: [], created: [], unassigned: [] } as Record<
    string,
    Issue[]
  >,
  failing: false,
}));
const push = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => '/issues',
}));
vi.mock('@/services/issues/queries', () => ({
  workspaceIssuesQuery: (scope: string) => ({
    queryKey: ['issues', scope],
    queryFn: async () => {
      if (state.failing) throw new Error('offline');
      return { issues: state.views[scope], nextCursor: null };
    },
    initialPageParam: undefined,
    getNextPageParam: () => undefined,
  }),
  flattenIssues: (data?: { pages: { issues: unknown[] }[] }) =>
    data?.pages.flatMap((page) => page.issues) ?? [],
}));
vi.mock('../../issues-tab/use-issue-member', () => ({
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
  state.views = {
    assigned: [issue({ id: 'a', key: 'ENG-1', title: 'Fix login' })],
    created: [
      issue({ id: 'c', key: 'OPS-4', title: 'Rotate keys', roomId: 'ops' }),
    ],
    unassigned: [
      issue({ id: 'u', key: 'ENG-9', title: 'Triage', assigneeId: null }),
    ],
  };
});
afterEach(cleanup);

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
