// @vitest-environment jsdom
import type { ChannelAudience, Room, WorkspaceRole } from '@conduit/contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubPointerApis } from '@/lib/__tests__/pointer';

import { tabsState } from '../../../lib/__tests__/fixtures';

const viewer = vi.hoisted(() => ({ role: 'member' as WorkspaceRole }));

vi.mock('@/services/workspaces/hooks', () => ({
  useWorkspaceRole: () => viewer.role,
}));
vi.mock('@/services/canvases/hooks', () => ({
  useCreateCanvas: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('@/services/canvases/queries', () => ({
  roomCanvasesQuery: () => ({ queryKey: ['canvases'] }),
}));
vi.mock('@/services/room-tabs/queries', () => ({
  roomTabsQuery: () => ({ queryKey: ['tabs'] }),
}));
vi.mock('@/services/rooms/queries', () => ({
  roomQuery: () => ({ queryKey: ['room'] }),
}));
vi.mock('@/features/issues/components/dialogs/enable-issues-dialog', () => ({
  EnableIssuesDialog: () => null,
}));
vi.mock('../room-link-dialog', () => ({ RoomLinkDialog: () => null }));
vi.mock('../room-folder-dialog', () => ({ RoomFolderDialog: () => null }));

import { ManageTabsNew } from '../manage-tabs/manage-tabs-new';
import { RoomTabAddMenu } from '../strip/room-tab-add-menu';

const roomWith = (
  post: ChannelAudience,
  role: 'member' | 'manager' = 'member'
): Room => ({
  id: 'r1',
  organizationId: 'o1',
  kind: 'channel',
  name: 'general',
  topic: null,
  description: null,
  visibility: 'public',
  permissions: {
    post,
    reply: 'everyone',
    mentionEveryone: 'everyone',
    tabs: 'everyone',
  },
  isDefault: false,
  archivedAt: null,
  memberCount: 2,
  createdById: null,
  createdAt: new Date(0),
  membership: {
    role,
    starredAt: null,
    sectionId: null,
    notify: null,
    mutedAt: null,
    closedAt: null,
  },
  archivedByName: null,
});

const menus = {
  'the + menu': (room: Room) => {
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity, retry: false } },
    });
    client.setQueryData(['room'], room);
    client.setQueryData(['tabs'], tabsState());
    client.setQueryData(['canvases'], []);
    render(
      <QueryClientProvider client={client}>
        <RoomTabAddMenu roomId={room.id} onOpenTab={vi.fn()} />
      </QueryClientProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add to channel' }));
  },
  'the New tab menu': (room: Room) => {
    render(<ManageTabsNew room={room} tabCount={2} />);
    fireEvent.click(screen.getByRole('button', { name: 'New tab' }));
  },
};

beforeEach(() => {
  stubPointerApis();
  viewer.role = 'member';
});
afterEach(cleanup);

describe.each(Object.entries(menus))('%s', (_name, open) => {
  const items = () =>
    screen.getAllByRole('menuitem').map((item) => item.textContent);

  it('offers Canvas to a member when everyone can post', () => {
    open(roomWith('everyone'));
    expect(items()).toContain('Canvas');
  });

  it('leaves Canvas out for a member when only managers can post', () => {
    open(roomWith('managers'));
    expect(items()).toContain('Link');
    expect(items()).not.toContain('Canvas');
  });

  it('keeps Canvas for a manager and a workspace admin when only managers can post', () => {
    open(roomWith('managers', 'manager'));
    expect(items()).toContain('Canvas');
    cleanup();

    viewer.role = 'admin';
    open(roomWith('managers'));
    expect(items()).toContain('Canvas');
  });
});
