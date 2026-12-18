// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { afterEach, expect, it, vi } from 'vitest';

import {
  RoomGroup,
  RoomGroupContent,
  RoomGroupEmpty,
  RoomGroupLabel,
} from '../room-sidebar';

vi.mock('next/navigation', () => ({ useParams: () => ({}) }));
vi.mock('@/features/workspace/context/workspace-provider', () => ({
  useWorkspace: () => ({ activeWorkspace: { id: 'workspace' } }),
}));
vi.mock('../room-dnd', () => ({ useRoomDndDrop: () => ({}) }));
vi.mock('@/services/activity/hooks', () => ({}));
vi.mock('@/services/activity/queries', () => ({}));
vi.mock('@/services/rooms/hooks', () => ({}));

afterEach(cleanup);

it('collapses a room group through the bridge and remembers it after remount', async () => {
  const agent = createAgent();
  const group = (
    <RoomGroup id="channels">
      <RoomGroupLabel icon={null}>Channels</RoomGroupLabel>
      <RoomGroupContent>
        <RoomGroupEmpty>No channels</RoomGroupEmpty>
      </RoomGroupContent>
    </RoomGroup>
  );
  const view = render(group);
  expect(screen.getByText('No channels')).toBeTruthy();
  const result = await agent.act({
    steps: [{ ref: 'Channels', action: 'setOpen', args: [false] }],
  });
  expect(result.ok, result.error?.message).toBe(true);
  await waitFor(() => expect(screen.queryByText('No channels')).toBeNull());
  view.unmount();
  render(group);
  expect(
    screen
      .getByRole('button', { name: 'Channels' })
      .getAttribute('aria-expanded')
  ).toBe('false');
});
