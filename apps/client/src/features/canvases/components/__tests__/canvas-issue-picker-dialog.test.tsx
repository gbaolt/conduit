// @vitest-environment jsdom
import type { Issue, IssueHit } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  infiniteQueryOptions,
  QueryClient,
  QueryClientProvider,
  queryOptions,
} from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { CanvasIssuePickerDialog } from '../canvas-issue-picker-dialog';

const { fetchAssigned, fetchSearch } = vi.hoisted(() => ({
  fetchAssigned: vi.fn<() => Promise<Issue[]>>(),
  fetchSearch: vi.fn<(text: string) => Promise<IssueHit[]>>(),
}));

vi.mock('@/services/issues/queries', () => ({
  workspaceIssuesQuery: (scope: string) =>
    infiniteQueryOptions({
      queryKey: ['issues', 'list', scope],
      queryFn: async () => ({
        issues: await fetchAssigned(),
        nextCursor: null as string | null,
      }),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: () => undefined,
      retry: false,
    }),
  flattenIssues: (data?: { pages: { issues: Issue[] }[] }) =>
    data?.pages.flatMap((page) => page.issues) ?? [],
}));
vi.mock('@/services/search/queries', () => ({
  searchQuery: (text: string) =>
    queryOptions({
      queryKey: ['search', text],
      queryFn: async () => ({ issues: await fetchSearch(text) }),
      retry: false,
      gcTime: 0,
    }),
}));
vi.mock('@/services/channels/queries', () => ({
  channelsQuery: queryOptions({
    queryKey: ['channels'],
    queryFn: async () => [{ id: 'r1', name: 'engineering' }],
  }),
}));

const assigned = (number: number, title: string, status = 'TODO') =>
  ({
    id: `issue-${number}`,
    roomId: 'r1',
    key: `ENG-${number}`,
    title,
    status,
  }) as Issue;
const hit = (number: number, title: string) =>
  ({
    id: `issue-${number}`,
    key: `ENG-${number}`,
    title,
    status: 'IN_PROGRESS',
    room: { id: 'r2', name: 'design', kind: 'channel' },
  }) as IssueHit;

function renderPicker() {
  const queryClient = new QueryClient();
  const onPick = vi.fn<(issueId: string) => void>();
  function Picker() {
    const [open, setOpen] = useState(true);
    return (
      <>
        <Button onClick={() => setOpen(true)}>Reopen</Button>
        <CanvasIssuePickerDialog
          open={open}
          onOpenChange={setOpen}
          onPick={onPick}
        />
      </>
    );
  }
  render(
    <QueryClientProvider client={queryClient}>
      <Picker />
    </QueryClientProvider>
  );
  return { queryClient, onPick };
}

const field = () => screen.getByLabelText<HTMLInputElement>(/^Search issues/);
const type = (value: string) =>
  fireEvent.change(field(), { target: { value } });
const press = (key: string) => fireEvent.keyDown(field(), { key });
const row = (name: RegExp) => screen.findByRole('option', { name });

beforeEach(() => {
  fetchAssigned.mockReset().mockResolvedValue([]);
  fetchSearch.mockReset().mockResolvedValue([]);
});
afterEach(cleanup);

it('lists the open issues assigned to the viewer before they type', async () => {
  fetchAssigned.mockResolvedValue([
    assigned(1, 'Ship the invite flow'),
    assigned(2, 'Old work', 'DONE'),
    assigned(3, 'Dropped work', 'CANCELED'),
  ]);
  const { onPick } = renderPicker();

  await row(/ENG-1.*Ship the invite flow/);
  expect(screen.getAllByRole('option')).toHaveLength(1);
  expect(await screen.findByText(/#engineering · Todo/)).toBeTruthy();
  expect(fetchSearch).not.toHaveBeenCalled();

  press('Enter');
  expect(onPick).toHaveBeenCalledWith('issue-1');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('searches by title and embeds the row the arrow keys reach', async () => {
  fetchSearch.mockResolvedValue([
    hit(7, 'Invite emails'),
    hit(8, 'Invite links'),
  ]);
  const { onPick } = renderPicker();

  type(' invite ');
  await row(/ENG-7/);
  expect(fetchSearch).toHaveBeenCalledWith('invite');
  press('ArrowDown');
  press('Enter');

  expect(onPick).toHaveBeenCalledWith('issue-8');
});

it('highlights the best match of a new search, even when an earlier row is still listed', async () => {
  fetchSearch.mockResolvedValueOnce([hit(7, 'Invite emails')]);
  fetchSearch.mockResolvedValueOnce([
    hit(8, 'Invite links'),
    hit(7, 'Invite emails'),
  ]);
  const { onPick } = renderPicker();

  type('invite');
  await row(/ENG-7/);
  type('invite l');
  await row(/ENG-8/);
  press('Enter');

  expect(onPick).toHaveBeenCalledWith('issue-8');
});

it('embeds a clicked row', async () => {
  fetchSearch.mockResolvedValue([hit(7, 'Invite emails')]);
  const { onPick } = renderPicker();

  type('ENG-7');
  fireEvent.click(await row(/ENG-7/));

  expect(onPick).toHaveBeenCalledWith('issue-7');
});

it('embeds nothing on Enter while the rows answer an earlier query', async () => {
  fetchSearch.mockResolvedValueOnce([hit(7, 'Invite emails')]);
  const { onPick } = renderPicker();
  type('invite');
  await row(/ENG-7/);

  let answer!: (hits: IssueHit[]) => void;
  fetchSearch.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve;
    })
  );
  type('billing');
  press('Enter');
  await waitFor(() => expect(fetchSearch).toHaveBeenCalledWith('billing'));
  press('Enter');
  expect(onPick).not.toHaveBeenCalled();

  await act(async () => answer([hit(9, 'Billing page')]));
  await row(/ENG-9/);
  press('Enter');
  expect(onPick).toHaveBeenCalledWith('issue-9');
});

it('embeds nothing after a failed refetch, and retries', async () => {
  fetchSearch.mockResolvedValueOnce([hit(7, 'Invite emails')]);
  const { queryClient, onPick } = renderPicker();
  type('invite');
  await row(/ENG-7/);

  fetchSearch.mockRejectedValueOnce(new Error('offline'));
  await act(() => queryClient.invalidateQueries({ queryKey: ['search'] }));
  expect(await screen.findByText("Couldn't load issues")).toBeTruthy();
  press('Enter');
  expect(onPick).not.toHaveBeenCalled();

  fetchSearch.mockResolvedValueOnce([hit(7, 'Invite emails')]);
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await row(/ENG-7/)).toBeTruthy();
});

it('says what to do when there is nothing to list', async () => {
  renderPicker();
  expect(
    await screen.findByText('No open issues assigned to you')
  ).toBeTruthy();

  type('ENG-404');
  expect(await screen.findByText('No issues found')).toBeTruthy();
});

it('clears the search and stops asking the server once closed', async () => {
  fetchSearch.mockResolvedValue([hit(7, 'Invite emails')]);
  const { queryClient } = renderPicker();
  type('invite');
  await row(/ENG-7/);

  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await act(() => queryClient.invalidateQueries());
  expect(fetchSearch).toHaveBeenCalledTimes(1);
  expect(fetchAssigned).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole('button', { name: 'Reopen' }));
  expect(field().value).toBe('');
});

it('lets the agent pick an issue by name', async () => {
  fetchSearch.mockResolvedValue([hit(7, 'Invite emails')]);
  const agent = createAgent();
  const { onPick } = renderPicker();
  type('invite');
  await row(/ENG-7/);

  const command = agent
    .snapshot()
    .find((each) => each.component.toLowerCase() === 'command');
  const result = await agent.act({
    steps: [{ ref: command!.ref, action: 'run', args: ['issue-7'] }],
  });

  expect(result.ok, result.error?.message).toBe(true);
  expect(onPick).toHaveBeenCalledWith('issue-7');
});
