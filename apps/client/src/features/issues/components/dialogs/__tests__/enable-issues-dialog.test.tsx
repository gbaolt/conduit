// @vitest-environment jsdom
import type { Room } from '@conduit/contract';
import { act, cleanup, screen } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import {
  renderWithQuery,
  visibleEntries,
} from '../../issue-fields/__tests__/render';
import { EnableIssuesDialog } from '../enable-issues-dialog';

type MutateOptions = { onSuccess?: () => void; onError?: (e: unknown) => void };
const mutate = vi.fn<(input: unknown, options: MutateOptions) => void>();

vi.mock('@/services/issues/hooks', () => ({
  useEnableIssues: () => ({ mutate, isPending: false }),
}));
vi.mock('@orpc/client', () => ({
  isDefinedError: (error: { defined?: boolean }) => error.defined === true,
}));

const room = { id: 'room-1', name: 'Engineering' } as Room;
const agent = createAgent();
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve)));
const onOpenChange = vi.fn();
const onEnabled = vi.fn();

async function open() {
  renderWithQuery(
    <EnableIssuesDialog
      room={room}
      open
      onOpenChange={onOpenChange}
      onEnabled={onEnabled}
    />
  );
  await settle();
}

const prefixInput = () =>
  screen.getByLabelText<HTMLInputElement>('Issue prefix');

beforeEach(() => {
  mutate.mockReset();
  onOpenChange.mockReset();
  onEnabled.mockReset();
});
afterEach(cleanup);

test('suggests the prefix from the channel name and enables with it', async () => {
  await open();
  expect(prefixInput().value).toBe('ENG');
  expect(screen.getByText('Turn on Issues in #Engineering')).toBeTruthy();
  expect(
    screen.getByText(
      "Issues will be numbered ENG-1, ENG-2, and so on. You can't change the prefix later."
    )
  ).toBeTruthy();

  const result = await agent.act({
    steps: [{ ref: 'Turn on Issues', action: 'press' }],
  });
  expect(result.ok, result.error?.message).toBe(true);
  expect(mutate.mock.calls[0]![0]).toEqual({ roomId: 'room-1', prefix: 'ENG' });

  mutate.mock.calls[0]![1].onSuccess?.();
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(onEnabled).toHaveBeenCalledTimes(1);
});

test('rejects a prefix that starts with a digit before submitting', async () => {
  await open();
  await agent.act({
    steps: [{ ref: 'Issue prefix', action: 'setValue', args: ['1AB'] }],
  });
  await agent.act({ steps: [{ ref: 'Turn on Issues', action: 'press' }] });

  expect(mutate).not.toHaveBeenCalled();
});

test('shows the taken error and stays open', async () => {
  await open();
  await agent.act({ steps: [{ ref: 'Turn on Issues', action: 'press' }] });
  act(() =>
    mutate.mock.calls[0]![1].onError?.({
      defined: true,
      code: 'ISSUE_PREFIX_TAKEN',
      message: 'x',
    })
  );

  expect(
    await screen.findByText('That prefix is taken in this workspace.')
  ).toBeTruthy();
  expect(onOpenChange).not.toHaveBeenCalledWith(false);
});

test('an agent can set the prefix and press Turn on Issues', async () => {
  await open();
  const labels = visibleEntries(agent.snapshot()).map((entry) => entry.label);
  expect(labels).toEqual(
    expect.arrayContaining(['Issue prefix', 'Turn on Issues', 'Cancel'])
  );

  const result = await agent.act({
    steps: [
      { ref: 'Issue prefix', action: 'setValue', args: ['ops'] },
      { ref: 'Turn on Issues', action: 'press' },
    ],
  });
  expect(result.ok, result.error?.message).toBe(true);
  expect(mutate.mock.calls[0]![0]).toEqual({ roomId: 'room-1', prefix: 'OPS' });
});
