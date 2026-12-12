import type { Room } from '@conduit/contract';
import { describe, expect, it } from 'vitest';

import { encodeLibraryCursor } from '@/room-library/domain/library-cursor';
import type { LibraryCursor } from '@/room-library/domain/room-library.repository';
import type {
  ListRoomLibraryQuery,
  RoomLibraryRepository,
  StoredLibraryItem,
} from '@/room-library/domain/room-library.repository';
import type { RoomsRepository } from '@/rooms/domain/rooms.repository';
import type { WorkspaceViewer } from '@/workspaces/domain/workspace-viewer';

import { RoomLibraryService } from './room-library.service';

const organizationId = 'org';
const viewerOf = (
  userId: string,
  workspaceRole: WorkspaceViewer['workspaceRole'] = 'member'
): WorkspaceViewer => ({ userId, organizationId, workspaceRole });
const alice = viewerOf('alice');

function roomOf(overrides: Partial<Room> = {}): Room {
  return {
    id: 'r1',
    organizationId,
    kind: 'channel',
    name: 'design',
    topic: null,
    description: null,
    visibility: 'public',
    permissions: {
      post: 'everyone',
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
      role: 'member',
      starredAt: null,
      sectionId: null,
      notify: null,
      mutedAt: null,
      closedAt: null,
    },
    archivedByName: null,
    ...overrides,
  };
}

const sharedBy = { id: 'bob', name: 'Bob' };
const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second));

const linkItem = (second: number): StoredLibraryItem => ({
  entry: {
    kind: 'link',
    url: `https://a.test/${second}`,
    title: null,
    domain: 'a.test',
    messageId: `m${second}`,
    sharedBy,
    sharedAt: at(second),
  },
  sortId: `m${second}:0`,
  createdAt: at(second),
});

const canvasItem = (createdById: string | null): StoredLibraryItem => ({
  entry: {
    kind: 'canvas',
    canvas: {
      id: 'c1',
      organizationId,
      roomId: 'r1',
      roomKind: 'channel',
      roomName: 'design',
      title: 'Plan',
      icon: null,
      coverPreset: null,
      createdById,
      updatedByName: null,
      createdAt: at(1),
      updatedAt: at(1),
    },
    sharedBy,
    sharedAt: at(1),
  },
  sortId: 'c1',
  createdAt: at(1),
});

function setup(
  room: Room | null,
  page: { items: StoredLibraryItem[]; next: LibraryCursor | null } = {
    items: [],
    next: null,
  }
) {
  const calls: ListRoomLibraryQuery[] = [];
  const library: RoomLibraryRepository = {
    list: async (query) => {
      calls.push(query);
      return page;
    },
  };
  const rooms = {
    find: async (_scope, roomId) => (room?.id === roomId ? room : null),
  } as RoomsRepository;
  return { service: new RoomLibraryService(library, rooms), calls };
}

const input = { roomId: 'r1', filter: 'all', sort: 'newest' } as const;

describe('RoomLibraryService', () => {
  it('refuses a private channel the viewer is not in, without reading the library', async () => {
    const { service, calls } = setup(
      roomOf({ visibility: 'private', membership: null })
    );

    await expect(service.list(alice, input)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(calls).toEqual([]);
  });

  it('refuses a room that does not exist', async () => {
    const { service, calls } = setup(null);

    await expect(service.list(alice, input)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(calls).toEqual([]);
  });

  it('lists a private channel for a member', async () => {
    const { service, calls } = setup(roomOf({ visibility: 'private' }));

    await service.list(alice, input);

    expect(calls).toHaveLength(1);
  });

  it('passes the filter, query, sort, and limit to the repository', async () => {
    const { service, calls } = setup(roomOf());

    await service.list(alice, {
      roomId: 'r1',
      filter: 'media',
      query: 'logo',
      sort: 'oldest',
      limit: 7,
    });

    expect(calls).toEqual([
      {
        organizationId,
        roomId: 'r1',
        filter: 'media',
        query: 'logo',
        sort: 'oldest',
        cursor: null,
        limit: 7,
      },
    ]);
  });

  it('defaults the page size and decodes the cursor', async () => {
    const { service, calls } = setup(roomOf());
    const position = { at: at(5), id: 'm5:0' };

    await service.list(alice, {
      ...input,
      cursor: encodeLibraryCursor(position),
    });

    expect(calls[0]).toMatchObject({ limit: 30, cursor: position });
  });

  it('starts from the first page for a cursor that is not ours', async () => {
    const { service, calls } = setup(roomOf());

    await service.list(alice, { ...input, cursor: 'garbage' });

    expect(calls[0]!.cursor).toBeNull();
  });

  it('returns no next cursor on the last page', async () => {
    const { service } = setup(roomOf(), {
      items: [linkItem(2), linkItem(1)],
      next: null,
    });

    const page = await service.list(alice, input);

    expect(page.nextCursor).toBeNull();
    expect(page.items).toHaveLength(2);
  });

  it('encodes where the next page starts, and keeps sort keys out of the items', async () => {
    const { service } = setup(roomOf(), {
      items: [linkItem(2), linkItem(1)],
      next: { at: at(1), id: 'm1:0' },
    });

    const page = await service.list(alice, input);

    expect(page.nextCursor).toBe(
      encodeLibraryCursor({ at: at(1), id: 'm1:0' })
    );
    expect(page.items[0]).toEqual(linkItem(2).entry);
  });

  it('adds the viewer access to a canvas', async () => {
    const { service } = setup(roomOf(), {
      items: [canvasItem('bob')],
      next: null,
    });

    const { items } = await service.list(alice, input);

    expect(items[0]).toMatchObject({
      kind: 'canvas',
      canvas: {
        id: 'c1',
        access: { edit: true, comment: true, manageSharing: false },
      },
    });
  });

  it('lets a workspace admin delete a canvas that they did not create', async () => {
    const { service } = setup(roomOf(), {
      items: [canvasItem('bob')],
      next: null,
    });

    const [member, admin] = await Promise.all([
      service.list(alice, input),
      service.list(viewerOf('root', 'admin'), input),
    ]);

    expect(member.items[0]).toMatchObject({
      canvas: { access: { delete: false } },
    });
    expect(admin.items[0]).toMatchObject({
      canvas: { access: { delete: true } },
    });
  });
});
