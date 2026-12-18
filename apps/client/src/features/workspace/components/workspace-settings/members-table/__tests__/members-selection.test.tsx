// @vitest-environment jsdom
import type { WorkspaceMember } from '@conduit/contract';
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { membersQuery } from '@/services/workspaces/queries';

import { MembersTable } from '../members-table';

const mutations = vi.hoisted(() => ({
  remove: vi.fn(),
  roles: vi.fn().mockResolvedValue({ done: ['survivor'], skipped: [] }),
  deactivate: vi.fn().mockResolvedValue({ done: ['survivor'], skipped: [] }),
}));

vi.mock('@/services/workspaces/hooks', () => ({
  useWorkspaceRole: () => 'owner',
  useRemoveMember: () => ({ mutate: mutations.remove, isPending: false }),
  useUpdateMemberRole: () => ({ mutate: vi.fn() }),
  useDeactivateMember: () => ({ mutate: vi.fn() }),
  useReactivateMember: () => ({ mutate: vi.fn() }),
  useUpdateMemberRoles: () => ({
    mutateAsync: mutations.roles,
    isPending: false,
  }),
  useDeactivateMembers: () => ({
    mutateAsync: mutations.deactivate,
    isPending: false,
  }),
  useReactivateMembers: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('../../invite-people-button', () => ({
  InvitePeopleButton: () => null,
}));
vi.mock('next/navigation', () => ({ usePathname: () => '/settings/members' }));

const members: WorkspaceMember[] = ['removed', 'survivor'].map((id) => ({
  memberId: id,
  userId: `user-${id}`,
  name: id,
  email: `${id}@example.com`,
  image: null,
  role: 'member',
  status: 'active',
  joinedAt: new Date('2026-01-01'),
}));
let client: QueryClient;

function Harness() {
  const { data = [] } = useQuery({ ...membersQuery, enabled: false });
  return <MembersTable members={data} viewerRole="owner" viewerId="viewer" />;
}

function row(name: string) {
  return screen.getByRole('row', { name: new RegExp(`${name}@example.com`) });
}

function select(name: string) {
  fireEvent.click(within(row(name)).getByRole('checkbox'));
}

function refetchMembers(next: WorkspaceMember[]) {
  client.setQueryData(membersQuery.queryKey, next);
}

async function removeThroughRowMenu() {
  fireEvent.click(screen.getByRole('button', { name: 'Actions for removed' }));
  fireEvent.click(
    await screen.findByRole('menuitem', { name: 'Remove from workspace' })
  );
  const dialog = await screen.findByRole('alertdialog');
  expect(within(dialog).getByRole('heading').textContent).toBe(
    'Remove removed?'
  );
  fireEvent.click(
    within(dialog).getByRole('button', { name: 'Remove removed' })
  );
  await waitFor(() =>
    expect(
      screen.queryByRole('row', { name: /removed@example.com/ })
    ).toBeNull()
  );
}

beforeAll(() => {
  window.matchMedia ??= vi.fn((media: string) => ({
    matches: true,
    media,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= function scrollIntoView() {};
});

beforeEach(() => {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(membersQuery.queryKey, members);
  mutations.remove.mockImplementation(({ memberId }: { memberId: string }) => {
    refetchMembers(members.filter((member) => member.memberId !== memberId));
  });
  render(
    <QueryClientProvider client={client}>
      <NuqsTestingAdapter>
        <Harness />
      </NuqsTestingAdapter>
    </QueryClientProvider>
  );
});

afterEach(() => {
  cleanup();
  client.clear();
  vi.clearAllMocks();
});

describe('member bulk selection after dataset changes', () => {
  it('closes the bar when the sole selected member is removed through its row action', async () => {
    select('removed');
    expect(await screen.findByText('1 selected')).toBeTruthy();
    await removeThroughRowMenu();
    await waitFor(() =>
      expect(
        screen.queryByRole('toolbar', { name: 'Member actions' })
      ).toBeNull()
    );
  });

  it('drops a selected member removed by a refetch', async () => {
    select('removed');
    expect(await screen.findByText('1 selected')).toBeTruthy();
    refetchMembers(members.filter((member) => member.memberId === 'survivor'));
    await waitFor(() =>
      expect(
        screen.queryByRole('toolbar', { name: 'Member actions' })
      ).toBeNull()
    );
  });

  it('keeps the survivor selected and sends only its id in a bulk action', async () => {
    select('removed');
    select('survivor');
    expect(await screen.findByText('2 selected')).toBeTruthy();
    await removeThroughRowMenu();
    await waitFor(() => expect(screen.getByText('1 selected')).toBeTruthy());
    expect(
      within(row('survivor')).getByRole('checkbox').getAttribute('aria-checked')
    ).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    await waitFor(() =>
      expect(mutations.deactivate).toHaveBeenCalledWith({ ids: ['survivor'] })
    );
  });

  it('closes an open Role menu when its last selected member vanishes', async () => {
    select('removed');
    const actions = await screen.findByRole('toolbar', {
      name: 'Member actions',
    });
    fireEvent.click(within(actions).getByRole('button', { name: 'Role' }));
    expect(await screen.findByRole('menuitem', { name: 'Admin' })).toBeTruthy();
    refetchMembers(members.filter((member) => member.memberId === 'survivor'));
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(screen.queryByText('1 selected')).toBeNull());
    select('survivor');
    expect(await screen.findByText('1 selected')).toBeTruthy();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('retains a selected member hidden only by a filter', async () => {
    select('removed');
    fireEvent.change(screen.getByRole('textbox', { name: /search/i }), {
      target: { value: 'survivor' },
    });
    await waitFor(() =>
      expect(
        screen.queryByRole('row', { name: /removed@example.com/ })
      ).toBeNull()
    );
    expect(screen.getByText('1 selected')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    await waitFor(() =>
      expect(mutations.deactivate).toHaveBeenCalledWith({ ids: ['removed'] })
    );
  });
});
