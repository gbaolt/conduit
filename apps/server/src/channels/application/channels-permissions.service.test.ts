import type { ChannelPermissions, Room } from '@conduit/contract';
import { describe, expect, it } from 'vitest';

import type { ChannelSectionsRepository } from '@/channels/domain/channel-sections.repository';
import {
  RoomsService,
  type RoomViewer,
} from '@/rooms/application/rooms.service';
import type { RoomsRepository } from '@/rooms/domain/rooms.repository';
import type { WorkspaceMembersRepository } from '@/workspaces/domain/workspace-members.repository';
import type { WorkspaceSettingsRepository } from '@/workspaces/domain/workspace-settings.repository';

import { ChannelsService } from './channels.service';

const membership = (
  role: 'member' | 'manager'
): NonNullable<Room['membership']> => ({
  role,
  starredAt: null,
  sectionId: null,
  notify: null,
  mutedAt: null,
  closedAt: null,
});

const everyone: ChannelPermissions = {
  post: 'everyone',
  reply: 'everyone',
  mentionEveryone: 'everyone',
  tabs: 'everyone',
};

const channelRoom = (overrides: Partial<Room> = {}): Room => ({
  id: 'r1',
  organizationId: 'org',
  kind: 'channel',
  name: 'design',
  topic: null,
  description: null,
  visibility: 'public',
  permissions: everyone,
  isDefault: false,
  archivedAt: null,
  memberCount: 2,
  createdById: null,
  createdAt: new Date(0),
  membership: membership('member'),
  archivedByName: null,
  ...overrides,
});

type Scenario = {
  room?: Partial<Room>;
  workspaceRole?: RoomViewer['workspaceRole'];
};

function setup({ room, workspaceRole = 'member' }: Scenario = {}) {
  const stored = { current: channelRoom(room) };
  const repository = {
    find: () => Promise.resolve(stored.current),
    setPermissions: (
      _scope: unknown,
      _roomId: string,
      patch: Partial<ChannelPermissions>
    ) => {
      stored.current = {
        ...stored.current,
        permissions: { ...stored.current.permissions, ...patch },
      };
      return Promise.resolve(stored.current);
    },
  } as unknown as RoomsRepository;
  const workspaceMembers = {} as unknown as WorkspaceMembersRepository;
  const service = new ChannelsService(
    repository,
    {} as unknown as ChannelSectionsRepository,
    workspaceMembers,
    {} as unknown as WorkspaceSettingsRepository,
    new RoomsService(repository, workspaceMembers)
  );
  const viewer: RoomViewer = {
    userId: 'u1',
    organizationId: 'org',
    workspaceRole,
  };
  return { service, viewer, stored };
}

describe('ChannelsService setPermissions with tabs', () => {
  it('lets a channel manager restrict tabs to managers and open them again', async () => {
    const { service, viewer, stored } = setup({
      room: { membership: membership('manager') },
    });

    const restricted = await service.setPermissions(viewer, 'r1', {
      tabs: 'managers',
    });
    expect(restricted.permissions).toEqual({ ...everyone, tabs: 'managers' });
    expect(stored.current.permissions.tabs).toBe('managers');

    const opened = await service.setPermissions(viewer, 'r1', {
      tabs: 'everyone',
    });
    expect(opened.permissions).toEqual(everyone);
    expect(stored.current.permissions.tabs).toBe('everyone');
  });

  it('leaves the other permissions alone', async () => {
    const { service, viewer } = setup({
      room: {
        membership: membership('manager'),
        permissions: { ...everyone, post: 'managers' },
      },
    });

    const room = await service.setPermissions(viewer, 'r1', {
      tabs: 'managers',
    });

    expect(room.permissions).toEqual({
      ...everyone,
      post: 'managers',
      tabs: 'managers',
    });
  });

  it('lets a workspace admin set tabs', async () => {
    const { service, viewer, stored } = setup({ workspaceRole: 'admin' });

    await service.setPermissions(viewer, 'r1', { tabs: 'managers' });

    expect(stored.current.permissions.tabs).toBe('managers');
  });

  it('refuses a regular member with FORBIDDEN and changes nothing', async () => {
    const { service, viewer, stored } = setup();

    await expect(
      service.setPermissions(viewer, 'r1', { tabs: 'managers' })
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(stored.current.permissions.tabs).toBe('everyone');
  });

  it('refuses a DM with FORBIDDEN even for a manager', async () => {
    const { service, viewer, stored } = setup({
      room: {
        kind: 'dm',
        visibility: 'private',
        membership: membership('manager'),
      },
    });

    await expect(
      service.setPermissions(viewer, 'r1', { tabs: 'managers' })
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(stored.current.permissions.tabs).toBe('everyone');
  });

  it('refuses an archived channel with CHANNEL_ARCHIVED', async () => {
    const { service, viewer, stored } = setup({
      room: { membership: membership('manager'), archivedAt: new Date(1) },
    });

    await expect(
      service.setPermissions(viewer, 'r1', { tabs: 'managers' })
    ).rejects.toMatchObject({ code: 'CHANNEL_ARCHIVED' });
    expect(stored.current.permissions.tabs).toBe('everyone');
  });
});
