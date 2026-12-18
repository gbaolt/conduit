// @vitest-environment jsdom
import { Button } from '@conduit/ui/components/button';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { agent, AgentBridge } from '@/components/agent-bridge';

const remove = {
  steps: [{ ref: 'Delete project', action: 'press' }],
};
const onDelete = vi.fn();

beforeEach(() => {
  onDelete.mockClear();
  render(
    <>
      <Button
        data-agent-confirm="Deletes the project and all its files"
        onClick={onDelete}
      >
        Delete project
      </Button>
      <AgentBridge />
    </>
  );
});

afterEach(cleanup);

async function answer(name: string) {
  const dialog = await screen.findByRole('alertdialog');
  expect(dialog.textContent).toContain('Deletes the project and all its files');
  expect(
    agent.snapshot().some((entry) => entry.label === 'Allow'),
    'the agent can see the confirm dialog'
  ).toBe(false);
  fireEvent.click(screen.getByRole('button', { name }));
}

test('a confirm-marked press is refused when the person declines', async () => {
  const result = agent.act(remove);
  await answer('Don’t allow');

  const { ok, error } = await result;
  expect(ok).toBe(false);
  expect(error?.message).toContain('said no');
  expect(onDelete).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
});

test('a confirm-marked press runs when the person approves', async () => {
  const result = agent.act(remove);
  await answer('Allow');

  const { ok, error } = await result;
  expect(ok, error?.message).toBe(true);
  expect(onDelete).toHaveBeenCalledTimes(1);
});

test('the prompt closes when the agent stops waiting', async () => {
  const controller = new AbortController();
  const result = agent.act(remove, { signal: controller.signal });
  await screen.findByRole('alertdialog');

  act(() => controller.abort());

  expect((await result).ok).toBe(false);
  expect(onDelete).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
});
