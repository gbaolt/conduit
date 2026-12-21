// @vitest-environment jsdom
import { act, cleanup, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import {
  agent,
  boardMock,
  queriesMock,
  resetState,
  servicesMock,
  settle,
  state,
  visibleEntries,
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
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(cleanup);

test('groups issues by status in order, with counts and row details', async () => {
  await renderTab();

  const headers = screen
    .getAllByRole('button', { expanded: true })
    .map((button) => button.textContent);
  expect(headers).toEqual(['In progress1', 'Todo1', 'Done1']);

  const row = screen.getByRole('button', { name: 'Open ENG-1 Fix login' });
  expect(within(row).getByText('ENG-1')).toBeTruthy();
  expect(within(row).getByText('Fix login')).toBeTruthy();
  expect(within(row).getByText('Dec 18')).toBeTruthy();
  expect(within(row).getByText('Bug')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'New issue' })).toBeTruthy();
});

test('an archived channel shows the banner, no New issue, and a disabled Status', async () => {
  state.room = { ...state.room, archivedAt: new Date() };
  await renderTab('?issue=ENG-1');

  expect(
    screen.getByText('This channel is archived. Issues are read only.')
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'New issue' })).toBeNull();
  const status = visibleEntries(agent.snapshot()).find(
    (entry) => entry.label === 'Status'
  );
  expect(status).toBeTruthy();
  expect(
    screen.getByRole('combobox', { name: 'Status' }).hasAttribute('disabled')
  ).toBe(true);
});

test('a channel with Issues on and no issues shows the first-issue empty state', async () => {
  state.issues = [];
  await renderTab();

  expect(screen.getByText('No issues yet')).toBeTruthy();
  expect(
    screen.getByText('Create the first issue for #engineering.')
  ).toBeTruthy();
});

test('a channel without Issues says they are off', async () => {
  state.prefix = null;
  await renderTab('?tab=issues');

  expect(screen.getByText('Issues are off in this channel')).toBeTruthy();
  expect(screen.queryByText('No issues yet')).toBeNull();
});

test('a failed list shows an error with retry, never the empty state', async () => {
  state.listError = true;
  await renderTab();

  expect(screen.getByText('Could not load issues')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  expect(screen.queryByText('No issues yet')).toBeNull();
});

test('loaded rows stay visible when a background refetch fails', async () => {
  const { client } = await renderTab();
  expect(screen.getByText('Fix login')).toBeTruthy();

  state.listError = true;
  await act(() => client.refetchQueries({ queryKey: ['issues'] }));
  await settle();

  expect(screen.getByText('Fix login')).toBeTruthy();
  expect(screen.queryByText('Could not load issues')).toBeNull();
});

test('opening a row sets ?issue to its key', async () => {
  const { onUrlUpdate } = await renderTab();
  screen.getByRole('button', { name: 'Open ENG-2 Write docs' }).click();
  await settle();

  expect(onUrlUpdate.mock.calls.at(-1)![0].searchParams.get('issue')).toBe(
    'ENG-2'
  );
});

test('every agent entry is named, including the controls the page needs', async () => {
  await renderTab('?issue=ENG-1');

  const entries = visibleEntries(agent.snapshot());
  for (const entry of entries) {
    expect(
      entry.label,
      `${entry.component} ${entry.ref} has no name`
    ).toBeTruthy();
  }
  const labels = entries.map((entry) => entry.label);
  expect(new Set(labels).size).toBe(labels.length);
  for (const label of [
    'New issue',
    'Open ENG-1 Fix login',
    'Title',
    'Status',
    'Close issue',
  ]) {
    expect(labels, `${label} is missing`).toContain(label);
  }
});
