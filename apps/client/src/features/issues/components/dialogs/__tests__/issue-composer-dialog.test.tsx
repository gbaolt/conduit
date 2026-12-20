// @vitest-environment jsdom
import { act, cleanup, screen } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import {
  renderWithQuery,
  visibleEntries,
} from '../../issue-fields/__tests__/render';
import { IssueComposerDialog } from '../issue-composer-dialog';

const mutate = vi.fn();
const members = [
  { userId: 'u1', name: 'Ada Lovelace', image: null },
  { userId: 'u2', name: 'Grace Hopper', image: null },
];

vi.mock('@/services/issues/hooks', () => ({
  useCreateIssue: () => ({ mutate, isPending: false }),
}));
vi.mock('@/services/rooms/queries', () => ({
  roomQuery: () => ({
    queryKey: ['room'],
    queryFn: async () => ({ visibility: 'public' }),
  }),
  roomMembersQuery: () => ({
    queryKey: ['members'],
    queryFn: async () => [],
  }),
}));
vi.mock('@/services/workspaces/queries', () => ({
  membersQuery: {
    queryKey: ['workspace'],
    queryFn: async () =>
      members.map((member) => ({ ...member, status: 'active' })),
  },
}));
vi.mock('@/services/issues/queries', () => ({
  roomIssuesQuery: () => ({
    queryKey: ['issues'],
    queryFn: async () => ({ issues: [], nextCursor: null }),
    initialPageParam: undefined,
    getNextPageParam: () => undefined,
  }),
  flattenIssues: (data?: { pages: { issues: unknown[] }[] }) =>
    data?.pages.flatMap((page) => page.issues) ?? [],
}));

const agent = createAgent();
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve)));
const onOpenChange = vi.fn();

function open() {
  renderWithQuery(
    <IssueComposerDialog roomId="room-1" open onOpenChange={onOpenChange} />
  );
  return settle();
}

beforeEach(() => {
  mutate.mockReset();
  onOpenChange.mockReset();
});
afterEach(cleanup);

test('an agent can find every control, fill them and create the issue', async () => {
  await open();

  const entries = visibleEntries(agent.snapshot());
  for (const entry of entries) {
    expect(entry.label, `${entry.component} has no name`).toBeTruthy();
  }
  const labels = entries.map((entry) => entry.label);
  for (const label of [
    'Title',
    'Description',
    'Status',
    'Priority',
    'Assignee',
    'Labels',
    'Due date',
    'Create issue',
  ]) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label);
  }

  const filled = await agent.act({
    steps: [
      { ref: 'Title', action: 'setValue', args: ['Fix login'] },
      { ref: 'Status', action: 'setValue', args: ['In progress'] },
      { ref: 'Priority', action: 'setValue', args: ['High'] },
    ],
  });
  expect(filled.ok, filled.error?.message).toBe(true);

  const pressed = await agent.act({
    steps: [{ ref: 'Create issue', action: 'press' }],
  });
  expect(pressed.ok, pressed.error?.message).toBe(true);
  expect(mutate).toHaveBeenCalledTimes(1);
  const [input] = mutate.mock.calls[0]!;
  expect(input).toMatchObject({
    roomId: 'room-1',
    requestKey: expect.any(String),
    fields: { title: 'Fix login', status: 'IN_PROGRESS', priority: 'HIGH' },
  });
});

test('a second submit after an error reuses the request key', async () => {
  await open();
  await agent.act({
    steps: [{ ref: 'Title', action: 'setValue', args: ['Fix login'] }],
  });
  const submit = { steps: [{ ref: 'Create issue', action: 'press' }] };
  await agent.act(submit);
  await agent.act(submit);

  expect(mutate).toHaveBeenCalledTimes(2);
  expect(mutate.mock.calls[1]![0].requestKey).toBe(
    mutate.mock.calls[0]![0].requestKey
  );
});

test('an empty title shows the error and does not create', async () => {
  await open();
  await agent.act({ steps: [{ ref: 'Create issue', action: 'press' }] });

  expect(await screen.findByText('Add a title.')).toBeTruthy();
  expect(mutate).not.toHaveBeenCalled();
});

test('Cancel closes without creating', async () => {
  await open();
  await agent.act({
    steps: [{ ref: 'Title', action: 'setValue', args: ['Draft'] }],
  });
  await agent.act({ steps: [{ ref: 'Cancel', action: 'press' }] });

  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(mutate).not.toHaveBeenCalled();
});
