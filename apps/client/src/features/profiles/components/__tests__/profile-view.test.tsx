// @vitest-environment jsdom
import type { Profile, WorkspaceMember } from '@conduit/contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ProfileView } from '../profile-view';

const state = vi.hoisted(() => ({
  pathname: '/channels/room-1',
  profile: async (): Promise<unknown> => null,
  members: [] as unknown[],
}));

vi.mock('next/navigation', () => ({
  usePathname: () => state.pathname,
  useRouter: () => ({ push: () => {} }),
}));
vi.mock('@/services/profiles/queries', () => ({
  profileQuery: (userId: string) => ({
    queryKey: ['profile', userId],
    queryFn: () => state.profile(),
  }),
}));
vi.mock('@/services/workspaces/queries', () => ({
  membersQuery: {
    queryKey: ['members'],
    queryFn: async () => state.members,
  },
}));
vi.mock('@/services/auth/queries', () => ({
  sessionQuery: {
    queryKey: ['session'],
    queryFn: async () => ({ user: { id: 'me' } }),
  },
}));
vi.mock('@/services/dms/queries', () => ({
  dmsQuery: {
    queryKey: ['dms'],
    queryFn: async () => [
      { id: 'dm-nina', members: [{ userId: 'me' }, { userId: 'nina' }] },
    ],
  },
}));
vi.mock('@/services/channels/queries', () => ({
  channelsQuery: { queryKey: ['channels'], queryFn: async () => [] },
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

const member = (patch: Partial<WorkspaceMember>): WorkspaceMember => ({
  memberId: 'm1',
  userId: 'nina',
  name: 'Nina Shah',
  email: 'nina@example.com',
  image: null,
  role: 'member',
  status: 'active',
  joinedAt: new Date(2026, 0, 2),
  ...patch,
});

const empty: Profile = {
  channels: [],
  issues: { items: [], total: 0 },
  files: { items: [], total: 0 },
};

const channels = (count: number): Profile['channels'] =>
  Array.from({ length: count }, (_, index) => ({
    id: `c${index}`,
    name: `channel-${index}`,
    visibility: 'public',
    memberCount: 2,
  }));

function renderView(userId = 'nina') {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <NuqsTestingAdapter>
        <ProfileView userId={userId} onClose={() => {}} />
      </NuqsTestingAdapter>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  state.pathname = '/channels/room-1';
  state.members = [member({})];
  state.profile = async () => empty;
});
afterEach(cleanup);

it('leaves out a section with nothing in it, and expands a long list', async () => {
  state.profile = async () => ({ ...empty, channels: channels(7) });
  renderView();

  const more = await screen.findByRole('button', { name: 'View all' });
  expect(screen.queryByText('Assigned issues')).toBeNull();
  expect(screen.queryByText('Files shared')).toBeNull();
  expect(screen.queryByText('channel-6')).toBeNull();
  expect(screen.getByRole('button', { name: 'Message' })).toBeTruthy();

  fireEvent.click(more);

  expect(screen.getByText('channel-6')).toBeTruthy();
  expect(more.getAttribute('aria-expanded')).toBe('true');
});

it('offers no Message button inside the DM with that person', async () => {
  state.pathname = '/dms/dm-nina';
  renderView();

  expect(await screen.findByText('Nothing in common yet')).toBeTruthy();
  await vi.waitFor(() =>
    expect(screen.queryByRole('button', { name: 'Message' })).toBeNull()
  );
});

it('shows your own profile with your notes and your titles', async () => {
  state.members = [member({ userId: 'me' })];
  state.profile = async () => ({ ...empty, channels: channels(1) });
  renderView('me');

  expect(await screen.findByText('Your channels')).toBeTruthy();
  expect(screen.getByText('Your profile')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Open your notes' })).toBeTruthy();
});

it('offers a deactivated person no actions', async () => {
  state.members = [member({ status: 'deactivated' })];
  renderView();

  expect(await screen.findByText('Nothing to show')).toBeTruthy();
  expect(screen.getByText('Deactivated')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Message' })).toBeNull();
});

it('shows a failed load as an error, never as an empty profile', async () => {
  state.profile = async () => {
    throw new Error('offline');
  };
  renderView();

  expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
  expect(screen.queryByText('Nothing in common yet')).toBeNull();
});
