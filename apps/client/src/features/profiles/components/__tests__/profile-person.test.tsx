// @vitest-environment jsdom
import type { WorkspaceMember } from '@conduit/contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { afterEach, expect, it, vi } from 'vitest';

import { ProfilePerson } from '../profile-person';

const state = vi.hoisted(() => ({
  shared: [] as unknown[],
  toasts: [] as string[],
  /** Holds back the channel list's refetch, so the profile's always lands first. */
  channelList: Promise.resolve() as Promise<void>,
  design: {
    id: 'design',
    name: 'design',
    kind: 'channel',
    visibility: 'public',
    archivedAt: null,
    membership: { role: 'member' },
    memberCount: 1,
    permissions: {},
  },
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/channels/room-1',
  useRouter: () => ({ push: () => {} }),
}));
vi.mock('@conduit/ui/components/toast', () => ({
  toast: {
    success: (message: string) => state.toasts.push(message),
    error: (message: string) => state.toasts.push(message),
  },
}));
vi.mock('@/lib/orpc', async () => {
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  const client = {
    profiles: {
      get: async () => ({
        channels: [...state.shared],
        issues: { items: [], total: 1 },
        files: { items: [], total: 0 },
      }),
    },
    channels: {
      list: async () => {
        await state.channelList;
        return [state.design];
      },
      members: {
        add: async () => {
          state.shared = [state.design];
        },
      },
    },
    rooms: {},
  };
  return { client, orpc: createTanstackQueryUtils(client) };
});
vi.mock('@/services/channels/queries', async () => {
  const { client, orpc } = await import('@/lib/orpc');
  return {
    channelsQuery: {
      queryKey: orpc.channels.list.key(),
      queryFn: () => client.channels.list({ archived: false }),
    },
  };
});
vi.mock('@/services/dms/queries', () => ({
  dmsQuery: { queryKey: ['dms'], queryFn: async () => [] },
}));
vi.mock('@/services/dms/hooks', () => ({
  useOpenDm: () => ({ mutate: () => {}, isPending: false }),
}));
vi.mock('@/services/workspaces/hooks', () => ({
  useWorkspaceRole: () => 'member',
}));
vi.mock('@/services/activity/hooks', () => ({
  usePresenceStatus: () => 'online',
}));
vi.mock('@/features/messages/hooks/use-room-name', () => ({
  useRoomName: () => ({ title: 'Nina' }),
}));

const nina: WorkspaceMember = {
  memberId: 'm1',
  userId: 'nina',
  name: 'Nina Shah',
  email: 'nina@example.com',
  image: null,
  role: 'member',
  status: 'active',
  joinedAt: new Date(2026, 0, 2),
};

afterEach(cleanup);

it('confirms adding someone to the last channel on offer, and stays closed after', async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <NuqsTestingAdapter>
        <ProfilePerson person={nina} isSelf={false} />
      </NuqsTestingAdapter>
    </QueryClientProvider>
  );
  const offer = await screen.findByRole('button', { name: 'Add to a channel' });
  await vi.waitFor(() => expect(offer).toHaveProperty('disabled', false));
  fireEvent.click(offer);

  const search = await screen.findByLabelText('Search channels');
  fireEvent.click(search);
  fireEvent.change(search, { target: { value: 'design' } });
  fireEvent.click(await screen.findByRole('option', { hidden: true }));

  let finishList = () => {};
  state.channelList = new Promise((resolve) => {
    finishList = resolve;
  });
  fireEvent.click(screen.getByRole('button', { name: 'Add', hidden: true }));
  await vi.waitFor(() =>
    expect(
      screen.queryByRole('button', { name: 'Add to a channel', hidden: true })
    ).toBeNull()
  );
  await act(async () => finishList());

  await vi.waitFor(() =>
    expect(state.toasts).toEqual(['Added Nina to #design'])
  );
  expect(screen.queryByRole('dialog')).toBeNull();

  state.shared = [];
  await act(async () => queryClient.invalidateQueries());
  expect(
    await screen.findByRole('button', { name: 'Add to a channel' })
  ).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
});
