// @vitest-environment jsdom
import type { Issue } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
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
} from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { CanvasIssuePickerDialog } from '../canvas-issue-picker-dialog';

const { fetchByKey } = vi.hoisted(() => ({
  fetchByKey: vi.fn<(key: string) => Promise<Issue>>(),
}));

vi.mock('@/services/issues/queries', () => ({
  issueQuery: (key: string) =>
    queryOptions({
      queryKey: ['issues', 'get', { key }],
      queryFn: () => fetchByKey(key),
      retry: false,
      gcTime: 0,
    }),
}));

const issue = {
  id: 'issue-42',
  roomId: 'r1',
  key: 'ENG-42',
  title: 'Ship the invite flow',
  status: 'TODO',
} as Issue;

function renderPicker(queryClient = new QueryClient()) {
  const onPick = vi.fn<(issueId: string) => void>();
  const onOpenChange = vi.fn<(open: boolean) => void>();
  render(
    <QueryClientProvider client={queryClient}>
      <CanvasIssuePickerDialog
        open
        onOpenChange={onOpenChange}
        onPick={onPick}
      />
    </QueryClientProvider>
  );
  return {
    queryClient,
    onPick,
    onOpenChange,
    input: screen.getByLabelText('Issue ID'),
  };
}

beforeEach(() => {
  fetchByKey.mockReset();
});
afterEach(cleanup);

it('embeds an issue by its typed ID from the keyboard', async () => {
  fetchByKey.mockResolvedValue(issue);
  const { onPick, onOpenChange, input } = renderPicker();

  fireEvent.change(input, { target: { value: ' eng-42 ' } });
  await screen.findByRole('button', { name: 'Embed ENG-42' });
  fireEvent.keyDown(input, { key: 'Enter' });

  expect(fetchByKey).toHaveBeenCalledWith('ENG-42');
  expect(onPick).toHaveBeenCalledWith('issue-42');
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

it('embeds the found issue through its named action', async () => {
  fetchByKey.mockResolvedValue(issue);
  const agent = createAgent();
  const { onPick, input } = renderPicker();

  fireEvent.change(input, { target: { value: 'ENG-42' } });
  await screen.findByRole('button', { name: 'Embed ENG-42' });
  const result = await agent.act({
    steps: [{ ref: 'Embed ENG-42', action: 'press' }],
  });

  expect(result.ok, result.error?.message).toBe(true);
  expect(onPick).toHaveBeenCalledWith('issue-42');
});

it('asks nothing of the server for a half-typed ID, and answers the same for every issue it cannot open', async () => {
  fetchByKey.mockRejectedValue(new Error('NOT_FOUND'));
  const { onPick, input } = renderPicker();

  fireEvent.change(input, { target: { value: 'ENG-' } });
  expect(screen.getByText('Type an issue ID, such as ENG-42.')).toBeTruthy();
  expect(fetchByKey).not.toHaveBeenCalled();

  fireEvent.change(input, { target: { value: 'ENG-7' } });
  expect(await screen.findByText('No issue ENG-7')).toBeTruthy();
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(onPick).not.toHaveBeenCalled();
});

it('clears input and disables the query when closed via Escape', async () => {
  fetchByKey.mockResolvedValue(issue);
  const queryClient = new QueryClient();
  const onPick = vi.fn<(issueId: string) => void>();

  function ControlledPicker() {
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
      <ControlledPicker />
    </QueryClientProvider>
  );

  const input = screen.getByLabelText('Issue ID');
  fireEvent.change(input, { target: { value: 'ENG-42' } });
  await screen.findByRole('button', { name: 'Embed ENG-42' });
  expect(fetchByKey).toHaveBeenCalledTimes(1);

  fireEvent.keyDown(input, { key: 'Escape' });
  await act(() => queryClient.invalidateQueries({ queryKey: ['issues'] }));
  expect(fetchByKey).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole('button', { name: 'Reopen' }));
  expect((screen.getByLabelText('Issue ID') as HTMLInputElement).value).toBe(
    ''
  );
});

it('does not embed on Enter after a failed refetch', async () => {
  fetchByKey.mockResolvedValue(issue);
  const { queryClient, onPick, input } = renderPicker();

  fireEvent.change(input, { target: { value: 'ENG-42' } });
  await screen.findByRole('button', { name: 'Embed ENG-42' });

  fetchByKey.mockRejectedValue(new Error('NOT_FOUND'));
  await act(() => queryClient.invalidateQueries({ queryKey: ['issues'] }));
  expect(await screen.findByText('No issue ENG-42')).toBeTruthy();

  fireEvent.keyDown(input, { key: 'Enter' });
  expect(onPick).not.toHaveBeenCalled();
});
