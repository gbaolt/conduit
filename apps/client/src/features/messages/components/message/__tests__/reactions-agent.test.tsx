// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { afterEach, expect, it, vi } from 'vitest';

import { MessageReactions } from '../message-reactions';

const toggle = vi.hoisted(() => vi.fn());
vi.mock('@/services/messages/hooks', () => ({
  useToggleReaction: () => toggle,
}));
vi.mock('../../../hooks/use-quick-reactions', () => ({
  useQuickReactions: () => ({ reactions: ['A', 'B'], replace: vi.fn() }),
}));

afterEach(cleanup);

it('toggles an existing reaction and selects a replacement slot by name', async () => {
  const message = { id: 'message', roomId: 'room', reactions: { A: ['me'] } };
  const agent = createAgent();
  render(<MessageReactions message={message} viewerId="me" canReact />);
  const chip = screen.getByRole('button', { name: 'React A, 1' });
  expect(chip.getAttribute('aria-pressed')).toBe('true');
  const reaction = await agent.act({
    steps: [{ ref: 'React A, 1', action: 'toggle' }],
  });
  expect(reaction.ok, reaction.error?.message).toBe(true);
  expect(toggle).toHaveBeenCalledWith(message, 'A');
  screen.getByRole('button', { name: 'Add reaction' }).click();
  await screen.findByText('Quick reactions');
  const slot = await agent.act({
    steps: [{ ref: 'Quick reactions', action: 'setValue', args: [['1']] }],
  });
  expect(slot.ok, slot.error?.message).toBe(true);
  await screen.findByText('Pick an emoji for slot 2');
});
