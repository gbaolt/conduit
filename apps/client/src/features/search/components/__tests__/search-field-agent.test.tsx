// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { afterEach, expect, it, vi } from 'vitest';

import { SearchField } from '../search-field';

const write = vi.hoisted(() => vi.fn());
vi.mock('nuqs', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useQueryStates: () => [{ q: '' }, write],
}));
vi.mock('@/services/channels/queries', () => ({ channelsQuery: {} }));
vi.mock('@tanstack/react-query', () => ({
  useQuery: vi.fn().mockReturnValue({
    data: [{ id: 'room', name: 'design', memberCount: 2 }],
  }),
}));
vi.mock('@/services/workspaces/hooks', () => ({
  useWorkspaceMembers: vi.fn().mockReturnValue({
    data: [
      {
        userId: 'j',
        name: 'Jane Doe',
        email: 'jane@example.com',
        status: 'active',
      },
    ],
  }),
}));
vi.mock('@/components/user-avatar', () => ({ UserAvatar: () => null }));

afterEach(cleanup);

it('lets an agent set a search query and choose a channel', async () => {
  const agent = createAgent();
  render(<SearchField />);
  const input = screen.getByLabelText('Search');
  input.focus();
  const entry = agent
    .snapshot()
    .find(
      (item) => item.actions.includes('setValue') && item.label === 'Search'
    );
  expect(entry).toBeDefined();
  const result = await agent.act({
    steps: [{ ref: entry!.ref, action: 'setValue', args: ['notes in:#de'] }],
  });
  expect(result.ok).toBe(true);

  const trigger = agent
    .snapshot()
    .find((item) => item.actions.includes('choose'));
  const opening = await agent.act({
    steps: [{ ref: trigger!.ref, action: 'open', args: [{ trigger: 'in:#' }] }],
  });
  expect(opening.ok).toBe(true);
  await screen.findAllByText('design');
  const menu = agent.snapshot().find((item) => item.actions.includes('choose'));
  expect(menu).toBeDefined();
  const choice = await agent.act({
    steps: [{ ref: menu!.ref, action: 'choose', args: ['room'] }],
  });
  expect(choice.ok).toBe(true);
  await waitFor(() =>
    expect(input).toHaveProperty('value', 'notes in:#design ')
  );
  await waitFor(() =>
    expect(write).toHaveBeenCalledWith({ q: 'notes in:#design' })
  );
  const removed = await agent.act({
    steps: [{ ref: 'Remove in #design', action: 'click' }],
  });
  expect(removed.ok, removed.error?.message).toBe(true);
  await waitFor(() => expect(write).toHaveBeenLastCalledWith({ q: 'notes' }));
});

it('quotes names with spaces on keyboard selection', async () => {
  render(<SearchField />);
  const input = screen.getByLabelText('Search');
  input.focus();
  fireEvent.input(input, { target: { value: 'from:@ja' } });
  fireEvent.keyDown(input, { key: ' ', code: 'Space', ctrlKey: true });
  await screen.findAllByText('Jane Doe');
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() =>
    expect(input).toHaveProperty('value', 'from:@"Jane Doe" ')
  );
});
