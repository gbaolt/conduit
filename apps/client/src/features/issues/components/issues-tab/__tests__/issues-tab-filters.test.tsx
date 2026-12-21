// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import {
  boardMock,
  listCalls,
  queriesMock,
  resetState,
  servicesMock,
  settle,
  state,
} from './fixtures';
import { renderTab } from './render-tab';

vi.mock('@/services/issues/queries', () => queriesMock());
vi.mock('../issue-board', () => boardMock());
vi.mock('@/services/issues/hooks', () => servicesMock.hooks());
vi.mock('@/services/rooms/queries', () => servicesMock.rooms());
vi.mock('@/services/room-tabs/queries', () => servicesMock.tabs());
vi.mock('@/services/messages/queries', () => servicesMock.messages());
vi.mock('@/services/workspaces/queries', () => ({
  membersQuery: {
    queryKey: ['workspace'],
    queryFn: async () =>
      state.members.map((member) => ({ ...member, status: 'active' })),
  },
}));
vi.mock('@/services/workspaces/hooks', () => ({
  useWorkspaceRole: () => 'member',
}));
vi.mock('../../dialogs/issue-composer-dialog', () => ({
  IssueComposerDialog: () => null,
}));
vi.mock('@/features/messages/components/conversation/conversation', () => ({
  // The issue's fields scroll with its thread, so the mock renders them above the log.
  Conversation: ({ issue }: { issue?: { leading: ReactNode } }) => (
    <div>
      {issue?.leading}
      Conversation
    </div>
  ),
}));

beforeEach(() => {
  resetState();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 20, 9) });
  Element.prototype.scrollIntoView = () => {};
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const rowKeys = () =>
  screen
    .queryAllByRole('button', { name: /^Open ENG-/ })
    .map((row) => row.getAttribute('aria-label')!.split(' ')[1]);
const lastUrl = (onUrlUpdate: {
  mock: { calls: [{ searchParams: URLSearchParams }][] };
}) => onUrlUpdate.mock.calls.at(-1)![0].searchParams;

test.each([
  ['status=TODO', { status: 'TODO' }, ['ENG-2'], 'Status: Todo'],
  ['priority=LOW', { priority: 'LOW' }, ['ENG-2'], 'Priority: Low'],
  [
    'assignee=user-2',
    { assigneeId: 'user-2' },
    ['ENG-1', 'ENG-3'],
    'Assignee: Maya Chen',
  ],
  ['assignee=none', { assigneeId: null }, ['ENG-2'], 'Assignee: Unassigned'],
  ['label=l1', { labelId: 'l1' }, ['ENG-1', 'ENG-3'], 'Label: Bug'],
  ['due=overdue', { dueTo: '2026-12-19' }, ['ENG-1'], 'Due date: Overdue'],
  [
    'due=week',
    { dueFrom: '2026-12-20', dueTo: '2026-12-26' },
    ['ENG-3'],
    'Due date: Due in the next 7 days',
  ],
])(
  '?%s reaches the request as filters and shows only matches',
  async (search, filters, keys, chip) => {
    await renderTab(`?${search}`);

    expect(listCalls).toContainEqual(filters);
    expect(rowKeys()).toEqual(keys);
    expect(
      screen.getByRole('button', {
        name: `Remove ${chip.replace(':', ' filter:')}`,
      })
    ).toBeTruthy();
  }
);

test('filters combine into one request, and each chip removes only its own', async () => {
  const { onUrlUpdate } = await renderTab(
    '?status=IN_PROGRESS&priority=HIGH&assignee=user-2&label=l1&due=overdue'
  );

  expect(listCalls).toContainEqual({
    status: 'IN_PROGRESS',
    priority: 'HIGH',
    assigneeId: 'user-2',
    labelId: 'l1',
    dueTo: '2026-12-19',
  });
  expect(rowKeys()).toEqual(['ENG-1']);

  fireEvent.click(
    screen.getByRole('button', { name: 'Remove Status filter: In progress' })
  );
  await settle();
  const params = lastUrl(onUrlUpdate);
  expect(params.get('status')).toBeNull();
  expect(params.get('label')).toBe('l1');
  expect(params.get('due')).toBe('overdue');
});

test('Clear filters removes every filter and shows the whole channel again', async () => {
  const { onUrlUpdate } = await renderTab('?status=TODO&label=l1&view=board');

  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  await settle();

  const params = lastUrl(onUrlUpdate);
  for (const key of ['status', 'priority', 'assignee', 'label', 'due'])
    expect(params.get(key)).toBeNull();
  expect(params.get('view')).toBe('board');
  expect(rowKeys()).toEqual(['ENG-1', 'ENG-2', 'ENG-3']);
  expect(screen.queryByRole('group', { name: 'Active filters' })).toBeNull();
});

test('picking a value from the Filter menu sets it in the URL', async () => {
  const { onUrlUpdate } = await renderTab();

  fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
  await settle();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Status' }));
  await settle();
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'Done' }));
  await settle();

  expect(lastUrl(onUrlUpdate).get('status')).toBe('DONE');
  expect(rowKeys()).toEqual(['ENG-3']);
});

test('filters that match nothing show a filtered empty state, never the first-issue one', async () => {
  const { onUrlUpdate } = await renderTab('?status=CANCELED');

  expect(screen.getByText('No matching issues')).toBeTruthy();
  expect(screen.queryByText('No issues yet')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Show all issues' }));
  await settle();
  expect(lastUrl(onUrlUpdate).get('status')).toBeNull();
  expect(rowKeys()).toEqual(['ENG-1', 'ENG-2', 'ENG-3']);
});

test('a channel with no issues keeps the first-issue empty state in the list', async () => {
  state.issues = [];
  await renderTab();

  expect(screen.getByText('No issues yet')).toBeTruthy();
  expect(screen.queryByText('No matching issues')).toBeNull();
});

test('switching views keeps the same filtered issues and the selection', async () => {
  const { onUrlUpdate } = await renderTab('?assignee=user-2');
  expect(rowKeys()).toEqual(['ENG-1', 'ENG-3']);

  fireEvent.click(screen.getByRole('button', { name: 'Board' }));
  await settle();
  expect(lastUrl(onUrlUpdate).get('view')).toBe('board');
  expect(screen.getByRole('region', { name: 'Issue board' })).toBeTruthy();
  expect(rowKeys()).toEqual(['ENG-1', 'ENG-3']);
  // The unfiltered request is the Filter menu's label choices; the issues area asks for one slice in both views.
  const filtered = listCalls.filter((call) => call !== undefined);
  expect(new Set(filtered.map((call) => JSON.stringify(call)))).toEqual(
    new Set([JSON.stringify({ assigneeId: 'user-2' })])
  );

  fireEvent.click(screen.getByRole('button', { name: 'List' }));
  await settle();
  expect(lastUrl(onUrlUpdate).get('view')).toBeNull();
  expect(screen.queryByRole('region', { name: 'Issue board' })).toBeNull();
  expect(rowKeys()).toEqual(['ENG-1', 'ENG-3']);
});

test('the board renders even when nothing matches, so its columns stay', async () => {
  await renderTab('?view=board&status=CANCELED');

  expect(screen.getByRole('region', { name: 'Issue board' })).toBeTruthy();
  expect(rowKeys()).toEqual([]);
  expect(screen.queryByText('No matching issues')).toBeNull();

  cleanup();
  state.issues = [];
  await renderTab('?view=board');
  expect(screen.getByRole('region', { name: 'Issue board' })).toBeTruthy();
  expect(screen.queryByText('No issues yet')).toBeNull();
});

test('an archived channel can filter and switch views but stays read only', async () => {
  state.room = { ...state.room, archivedAt: new Date() };
  await renderTab('?view=board&status=TODO');

  expect(
    screen.getByText('This channel is archived. Issues are read only.')
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'New issue' })).toBeNull();
  const board = screen.getByRole('region', { name: 'Issue board' });
  expect(board.dataset.canEdit).toBe('false');
  expect(rowKeys()).toEqual(['ENG-2']);
  expect(screen.getByRole('button', { name: 'Filter' })).toBeTruthy();
});

test('an editor gets an editable board', async () => {
  await renderTab('?view=board');

  expect(
    screen.getByRole('region', { name: 'Issue board' }).dataset.canEdit
  ).toBe('true');
});

test('closing the issue returns focus to the row that opened it', async () => {
  await renderTab();
  const row = await screen.findByRole('button', {
    name: 'Open ENG-2 Write docs',
  });
  row.focus();
  fireEvent.click(row);
  await settle();

  fireEvent.click(screen.getByRole('button', { name: 'Close issue' }));
  await settle();

  expect(document.activeElement).toBe(
    screen.getByRole('button', { name: 'Open ENG-2 Write docs' })
  );
});

test('after a view switch, closing focuses the card with the same key', async () => {
  await renderTab('?issue=ENG-1');

  fireEvent.click(screen.getByRole('button', { name: 'Board' }));
  await settle();
  fireEvent.click(screen.getByRole('button', { name: 'Close issue' }));
  await settle();

  expect(document.activeElement?.getAttribute('aria-label')).toBe(
    'Open ENG-1 Fix login'
  );
});

test('on narrow viewports, Assignee and Due date filters drill down in place inside one menu', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  const { onUrlUpdate } = await renderTab();

  fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
  await settle();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Assignee' }));
  await settle();

  expect(screen.getByRole('menuitem', { name: /Back/ })).toBeTruthy();
  expect(screen.getAllByRole('menu')).toHaveLength(1);
  fireEvent.click(screen.getByRole('menuitemradio', { name: /Maya Chen/ }));
  await settle();
  expect(lastUrl(onUrlUpdate).get('assignee')).toBe('user-2');

  fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
  await settle();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Due date' }));
  await settle();
  expect(screen.getByRole('menuitem', { name: /Back/ })).toBeTruthy();
  expect(screen.getAllByRole('menu')).toHaveLength(1);
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'Overdue' }));
  await settle();
  expect(lastUrl(onUrlUpdate).get('due')).toBe('overdue');
});

test('on narrow viewports, drilling into a filter and pressing ArrowLeft moves focus to the first item', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  await renderTab();

  fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
  await settle();
  const assignee = screen.getByRole('menuitem', { name: 'Assignee' });
  assignee.focus();
  fireEvent.keyDown(assignee, { key: 'Enter' });
  await settle();

  const back = await screen.findByRole('menuitem', { name: /Back/ });
  await waitFor(() => expect(document.activeElement).toBe(back));

  fireEvent.keyDown(back, { key: 'ArrowLeft' });
  const first = await screen.findByRole('menuitem', { name: 'Status' });
  await waitFor(() => expect(document.activeElement).toBe(first));
});
