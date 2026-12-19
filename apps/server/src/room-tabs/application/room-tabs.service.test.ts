import {
  MAX_ROOM_BOOKMARKS,
  MAX_ROOM_TABS,
  type Room,
  type RoomBookmark,
  type RoomFolder,
  type RoomTabLayout,
} from '@conduit/contract';
import { describe, expect, it } from 'vitest';

import {
  type NewRoomBookmark,
  type NewRoomFolder,
  type RoomBookmarkPatch,
  RoomTabsRepository,
  type RoomTabsSnapshot,
} from '@/room-tabs/domain/room-tabs.repository';
import { roomTabError } from '@/room-tabs/domain/room-tabs-errors';
import {
  RoomsService,
  type RoomViewer,
} from '@/rooms/application/rooms.service';
import type { RoomsRepository } from '@/rooms/domain/rooms.repository';
import type { WorkspaceMembersRepository } from '@/workspaces/domain/workspace-members.repository';

import { RoomTabsService } from './room-tabs.service';

const ORG = 'org';
const ROOM_ID = 'r1';
const OTHER_ROOM_ID = 'r2';

class FakeRoomTabsRepository extends RoomTabsRepository {
  roomKind: RoomTabsSnapshot['roomKind'] = 'channel';
  issuePrefix: string | null = null;
  readonly layouts = new Map<string, RoomTabLayout>();
  readonly canvases: { id: string; roomId: string | null; title: string }[] =
    [];
  readonly files: { id: string; roomId: string; name: string }[] = [];
  folders: RoomFolder[] = [];
  bookmarks: RoomBookmark[] = [];
  private sequence = 0;

  getState(roomId: string): Promise<RoomTabsSnapshot> {
    return Promise.resolve({
      roomKind: this.roomKind,
      issuePrefix: this.issuePrefix,
      layout: this.layouts.get(roomId) ?? { order: [], hidden: [] },
      folders: this.folders.filter((folder) => folder.roomId === roomId),
      bookmarks: this.bookmarks.filter((b) => b.roomId === roomId),
      roomCanvasIds: this.canvases
        .filter((canvas) => canvas.roomId === roomId)
        .map((canvas) => canvas.id),
    });
  }

  setLayout(roomId: string, layout: RoomTabLayout) {
    this.layouts.set(roomId, layout);
    return Promise.resolve(layout);
  }

  findFolder(folderId: string) {
    return Promise.resolve(
      this.folders.find((folder) => folder.id === folderId) ?? null
    );
  }

  createFolder(input: NewRoomFolder) {
    if (
      this.folders.some(
        (f) => f.roomId === input.roomId && f.name === input.name
      )
    ) {
      return Promise.reject(roomTabError('NAME_TAKEN'));
    }
    const folder: RoomFolder = {
      id: `folder-${++this.sequence}`,
      roomId: input.roomId,
      name: input.name,
      createdAt: new Date(0),
    };
    this.folders.push(folder);
    return Promise.resolve(folder);
  }

  renameFolder(folderId: string, name: string) {
    const folder = this.folders.find((f) => f.id === folderId);
    if (!folder) return Promise.reject(roomTabError('NOT_FOUND'));
    if (
      this.folders.some((f) => f.roomId === folder.roomId && f.name === name)
    ) {
      return Promise.reject(roomTabError('NAME_TAKEN'));
    }
    folder.name = name;
    return Promise.resolve(folder);
  }

  deleteFolder(folderId: string) {
    this.folders = this.folders.filter((folder) => folder.id !== folderId);
    this.bookmarks = this.bookmarks.filter((b) => b.folderId !== folderId);
    return Promise.resolve();
  }

  findBookmark(bookmarkId: string) {
    return Promise.resolve(
      this.bookmarks.find((bookmark) => bookmark.id === bookmarkId) ?? null
    );
  }

  findCanvasTarget(canvasId: string) {
    return Promise.resolve(
      this.canvases.find((canvas) => canvas.id === canvasId) ?? null
    );
  }

  findFileTarget(fileId: string) {
    return Promise.resolve(
      this.files.find((file) => file.id === fileId) ?? null
    );
  }

  addBookmark(input: NewRoomBookmark) {
    const siblings = this.bookmarks.filter(
      (b) => b.roomId === input.roomId && b.folderId === input.folderId
    );
    const bookmark: RoomBookmark = {
      id: `bookmark-${++this.sequence}`,
      roomId: input.roomId,
      folderId: input.folderId,
      kind: input.kind,
      title: input.title,
      emoji: input.emoji,
      url: input.url,
      canvasId: input.canvasId,
      fileId: input.fileId,
      position: siblings.length,
      createdBy: { id: input.createdById, name: input.createdById },
      createdAt: new Date(0),
    };
    this.bookmarks.push(bookmark);
    return Promise.resolve(bookmark);
  }

  updateBookmark(bookmarkId: string, patch: RoomBookmarkPatch) {
    const bookmark = this.bookmarks.find((b) => b.id === bookmarkId);
    if (!bookmark) return Promise.reject(roomTabError('NOT_FOUND'));
    Object.assign(bookmark, patch);
    return Promise.resolve(bookmark);
  }

  moveBookmark(bookmarkId: string, folderId: string | null, position: number) {
    const bookmark = this.bookmarks.find((b) => b.id === bookmarkId);
    if (!bookmark) return Promise.reject(roomTabError('NOT_FOUND'));
    Object.assign(bookmark, { folderId, position });
    return Promise.resolve(bookmark);
  }

  removeBookmark(bookmarkId: string) {
    this.bookmarks = this.bookmarks.filter((b) => b.id !== bookmarkId);
    return Promise.resolve();
  }
}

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

const managersOnly: Room['permissions'] = {
  post: 'everyone',
  reply: 'everyone',
  mentionEveryone: 'everyone',
  tabs: 'managers',
};

const channelRoom = (overrides: Partial<Room> = {}): Room => ({
  id: ROOM_ID,
  organizationId: ORG,
  kind: 'channel',
  name: 'design',
  topic: null,
  description: null,
  visibility: 'public',
  permissions: { ...managersOnly, tabs: 'everyone' },
  isDefault: false,
  archivedAt: null,
  memberCount: 2,
  createdById: null,
  createdAt: new Date(0),
  membership: membership('member'),
  archivedByName: null,
  ...overrides,
});

const newLink = (folderId: string | null, url: string): NewRoomBookmark => ({
  organizationId: ORG,
  roomId: ROOM_ID,
  folderId,
  kind: 'link',
  title: url,
  emoji: null,
  url,
  canvasId: null,
  fileId: null,
  createdById: 'u1',
});

const newFolder = (name: string): NewRoomFolder => ({
  organizationId: ORG,
  roomId: ROOM_ID,
  name,
  createdById: 'u1',
});

type Scenario = {
  room?: Partial<Room>;
  workspaceRole?: RoomViewer['workspaceRole'];
};

/** The service over an in-memory repository, seeded with two folders, a top-level link, and a link in the first folder. */
async function fixture({ room, workspaceRole = 'member' }: Scenario = {}) {
  const repo = new FakeRoomTabsRepository();
  repo.roomKind = room?.kind ?? 'channel';
  const rooms = new RoomsService(
    {
      find: () => Promise.resolve(channelRoom(room)),
    } as unknown as RoomsRepository,
    {} as unknown as WorkspaceMembersRepository
  );
  const service = new RoomTabsService(repo, rooms);
  const viewer: RoomViewer = {
    userId: 'u1',
    organizationId: ORG,
    workspaceRole,
  };
  const folder = await repo.createFolder(newFolder('Docs'));
  const otherFolder = await repo.createFolder(newFolder('Specs'));
  const topLink = await repo.addBookmark(
    newLink(null, 'https://example.com/a')
  );
  const folderLink = await repo.addBookmark(
    newLink(folder.id, 'https://example.com/b')
  );
  return { repo, service, viewer, folder, otherFolder, topLink, folderLink };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;

async function seedFolders(repo: FakeRoomTabsRepository, count: number) {
  const folders: RoomFolder[] = [];
  for (let i = 0; i < count; i++) {
    folders.push(await repo.createFolder(newFolder(`Folder ${i}`)));
  }
  return folders;
}

/** Messages and Files are always tabs, so this many folders fills the tab strip. */
const FOLDERS_TO_FILL_TABS = MAX_ROOM_TABS - 2;

const tabOperations = [
  {
    name: 'setLayout',
    run: (f: Fixture) =>
      f.service.setLayout(f.viewer, { roomId: ROOM_ID, order: [], hidden: [] }),
  },
  {
    name: 'createFolder',
    run: (f: Fixture) =>
      f.service.createFolder(f.viewer, { roomId: ROOM_ID, name: 'New' }),
  },
  {
    name: 'addBookmark (top-level link)',
    run: (f: Fixture) =>
      f.service.addBookmark(f.viewer, {
        roomId: ROOM_ID,
        kind: 'link',
        folderId: null,
        url: 'https://example.com/new',
      }),
  },
  {
    name: 'updateBookmark (top-level link)',
    run: (f: Fixture) =>
      f.service.updateBookmark(f.viewer, {
        bookmarkId: f.topLink.id,
        title: 'Renamed',
      }),
  },
  {
    name: 'moveBookmark (top-level link, reorder)',
    run: (f: Fixture) =>
      f.service.moveBookmark(f.viewer, {
        bookmarkId: f.topLink.id,
        folderId: null,
        position: 0,
      }),
  },
  {
    name: 'moveBookmark (top-level link into a folder)',
    run: (f: Fixture) =>
      f.service.moveBookmark(f.viewer, {
        bookmarkId: f.topLink.id,
        folderId: f.folder.id,
        position: 0,
      }),
  },
  {
    name: 'removeBookmark (top-level link)',
    run: (f: Fixture) => f.service.removeBookmark(f.viewer, f.topLink.id),
  },
];

const folderOperations = [
  {
    name: 'renameFolder',
    run: (f: Fixture) =>
      f.service.renameFolder(f.viewer, {
        folderId: f.folder.id,
        name: 'Moved',
      }),
  },
  {
    name: 'deleteFolder',
    run: (f: Fixture) => f.service.deleteFolder(f.viewer, f.folder.id),
  },
  {
    name: 'addBookmark (link in a folder)',
    run: (f: Fixture) =>
      f.service.addBookmark(f.viewer, {
        roomId: ROOM_ID,
        kind: 'link',
        folderId: f.folder.id,
        url: 'https://example.com/new',
      }),
  },
  {
    name: 'updateBookmark (link in a folder)',
    run: (f: Fixture) =>
      f.service.updateBookmark(f.viewer, {
        bookmarkId: f.folderLink.id,
        title: 'Renamed',
      }),
  },
  {
    name: 'moveBookmark (between folders)',
    run: (f: Fixture) =>
      f.service.moveBookmark(f.viewer, {
        bookmarkId: f.folderLink.id,
        folderId: f.otherFolder.id,
        position: 0,
      }),
  },
  {
    name: 'removeBookmark (link in a folder)',
    run: (f: Fixture) => f.service.removeBookmark(f.viewer, f.folderLink.id),
  },
];

/** The outcomes that hold for every write, whichever policy action it needs. */
function expectSharedPolicy(run: (f: Fixture) => Promise<unknown>) {
  it('lets a member through when tabs is open to everyone', async () => {
    await run(await fixture());
  });

  it('lets a channel manager through when tabs is managers only', async () => {
    await run(
      await fixture({
        room: { permissions: managersOnly, membership: membership('manager') },
      })
    );
  });

  it('lets a workspace admin in the channel through when tabs is managers only', async () => {
    await run(
      await fixture({
        room: { permissions: managersOnly },
        workspaceRole: 'admin',
      })
    );
  });

  it('lets anyone in a DM through even when tabs is managers only', async () => {
    await run(
      await fixture({
        room: { kind: 'dm', visibility: 'private', permissions: managersOnly },
      })
    );
  });

  it('refuses with CHANNEL_ARCHIVED in an archived channel', async () => {
    const f = await fixture({ room: { archivedAt: new Date(1) } });
    await expect(run(f)).rejects.toMatchObject({ code: 'CHANNEL_ARCHIVED' });
  });

  it('answers NOT_FOUND for a private channel the viewer is not in', async () => {
    const f = await fixture({
      room: { visibility: 'private', membership: null },
    });
    await expect(run(f)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
}

describe.each(tabOperations)('RoomTabsService $name (editTabs)', ({ run }) => {
  expectSharedPolicy(run);

  it('refuses a member with FORBIDDEN when tabs is managers only', async () => {
    const f = await fixture({ room: { permissions: managersOnly } });
    await expect(run(f)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe.each(folderOperations)(
  'RoomTabsService $name (editFolders)',
  ({ run }) => {
    expectSharedPolicy(run);

    it('lets a member through when tabs is managers only', async () => {
      await run(await fixture({ room: { permissions: managersOnly } }));
    });
  }
);

describe('RoomTabsService get', () => {
  it('returns the normalized layout with the folders and bookmarks', async () => {
    const f = await fixture();

    const state = await f.service.get(f.viewer, ROOM_ID);

    expect(state.layout).toEqual({
      order: [
        'messages',
        'files',
        `folder:${f.folder.id}`,
        `folder:${f.otherFolder.id}`,
        `link:${f.topLink.id}`,
      ],
      hidden: [],
    });
    expect(state.folders.map((folder) => folder.id)).toEqual([
      f.folder.id,
      f.otherFolder.id,
    ]);
    expect(state.bookmarks.map((bookmark) => bookmark.id)).toEqual([
      f.topLink.id,
      f.folderLink.id,
    ]);
  });

  it('still succeeds in an archived channel', async () => {
    const f = await fixture({ room: { archivedAt: new Date(1) } });

    await expect(f.service.get(f.viewer, ROOM_ID)).resolves.toMatchObject({
      folders: [expect.anything(), expect.anything()],
    });
  });

  it('answers NOT_FOUND for a private channel the viewer is not in', async () => {
    const f = await fixture({
      room: { visibility: 'private', membership: null },
    });

    await expect(f.service.get(f.viewer, ROOM_ID)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('RoomTabsService setLayout', () => {
  it('drops missing targets, pins Messages first, keeps Files, and appends the rest', async () => {
    const f = await fixture();
    f.repo.canvases.push({ id: 'c1', roomId: ROOM_ID, title: 'Plan' });

    const layout = await f.service.setLayout(f.viewer, {
      roomId: ROOM_ID,
      order: [
        `link:${f.topLink.id}`,
        'canvas:ghost',
        'folder:gone',
        'messages',
      ],
      hidden: ['messages', 'files', 'canvas:ghost'],
    });

    expect(layout).toEqual({
      order: [
        'messages',
        `link:${f.topLink.id}`,
        'files',
        'canvas:c1',
        `folder:${f.folder.id}`,
        `folder:${f.otherFolder.id}`,
      ],
      hidden: ['files'],
    });
    expect(f.repo.layouts.get(ROOM_ID)).toEqual(layout);
  });

  it('drops a canvas that is filed inside a folder', async () => {
    const f = await fixture();
    f.repo.canvases.push({ id: 'c1', roomId: ROOM_ID, title: 'Plan' });
    await f.service.addBookmark(f.viewer, {
      roomId: ROOM_ID,
      kind: 'canvas',
      folderId: f.folder.id,
      canvasId: 'c1',
    });

    const layout = await f.service.setLayout(f.viewer, {
      roomId: ROOM_ID,
      order: ['canvas:c1'],
      hidden: [],
    });

    expect(layout.order).not.toContain('canvas:c1');
  });

  it('refuses with TAB_LIMIT_REACHED when the resolved tabs exceed the limit', async () => {
    const f = await fixture();
    await seedFolders(f.repo, MAX_ROOM_TABS);

    await expect(
      f.service.setLayout(f.viewer, { roomId: ROOM_ID, order: [], hidden: [] })
    ).rejects.toMatchObject({ code: 'TAB_LIMIT_REACHED' });
  });
});

describe('RoomTabsService folders', () => {
  it('creates a folder with a trimmed name', async () => {
    const f = await fixture();

    const folder = await f.service.createFolder(f.viewer, {
      roomId: ROOM_ID,
      name: '  Launch  ',
    });

    expect(folder).toMatchObject({ roomId: ROOM_ID, name: 'Launch' });
  });

  it('refuses a duplicate folder name with NAME_TAKEN', async () => {
    const f = await fixture();

    await expect(
      f.service.createFolder(f.viewer, { roomId: ROOM_ID, name: 'Docs' })
    ).rejects.toMatchObject({ code: 'NAME_TAKEN' });
    await expect(
      f.service.renameFolder(f.viewer, {
        folderId: f.otherFolder.id,
        name: 'Docs',
      })
    ).rejects.toMatchObject({ code: 'NAME_TAKEN' });
  });

  it('answers NOT_FOUND for a folder that does not exist', async () => {
    const f = await fixture();

    await expect(
      f.service.renameFolder(f.viewer, { folderId: 'missing', name: 'X' })
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      f.service.deleteFolder(f.viewer, 'missing')
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('deletes the folder together with its items', async () => {
    const f = await fixture();

    await f.service.deleteFolder(f.viewer, f.folder.id);

    const state = await f.service.get(f.viewer, ROOM_ID);
    expect(state.folders.map((folder) => folder.id)).toEqual([
      f.otherFolder.id,
    ]);
    expect(state.bookmarks.map((bookmark) => bookmark.id)).toEqual([
      f.topLink.id,
    ]);
  });

  it('refuses a new folder with TAB_LIMIT_REACHED when the tab strip is full', async () => {
    const f = await fixture();
    await seedFolders(f.repo, FOLDERS_TO_FILL_TABS - 3);

    await expect(
      f.service.createFolder(f.viewer, { roomId: ROOM_ID, name: 'One more' })
    ).rejects.toMatchObject({ code: 'TAB_LIMIT_REACHED' });
  });

  it('refuses a new folder with BOOKMARK_LIMIT_REACHED when the room holds the most items', async () => {
    const f = await fixture();
    for (
      let i = f.repo.folders.length + f.repo.bookmarks.length;
      i < MAX_ROOM_BOOKMARKS;
      i++
    ) {
      await f.repo.addBookmark(
        newLink(f.folder.id, `https://example.com/${i}`)
      );
    }

    await expect(
      f.service.createFolder(f.viewer, { roomId: ROOM_ID, name: 'One more' })
    ).rejects.toMatchObject({ code: 'BOOKMARK_LIMIT_REACHED' });
  });
});

describe('RoomTabsService addBookmark', () => {
  it('titles a link with its URL host when no title is given', async () => {
    const f = await fixture();

    const bookmark = await f.service.addBookmark(f.viewer, {
      roomId: ROOM_ID,
      kind: 'link',
      folderId: null,
      url: 'https://docs.example.com/guide',
    });

    expect(bookmark).toMatchObject({
      kind: 'link',
      title: 'docs.example.com',
      url: 'https://docs.example.com/guide',
      canvasId: null,
      fileId: null,
    });
  });

  it('keeps a title the caller gave, trimmed, with its emoji', async () => {
    const f = await fixture();

    const bookmark = await f.service.addBookmark(f.viewer, {
      roomId: ROOM_ID,
      kind: 'link',
      folderId: null,
      url: 'https://docs.example.com/guide',
      title: '  Guide  ',
      emoji: '📘',
    });

    expect(bookmark).toMatchObject({ title: 'Guide', emoji: '📘' });
  });

  it('titles a canvas and a file after their own names when no title is given', async () => {
    const f = await fixture();
    f.repo.canvases.push({ id: 'c1', roomId: ROOM_ID, title: ' Roadmap ' });
    f.repo.files.push({ id: 'file1', roomId: ROOM_ID, name: 'spec.pdf' });

    const canvas = await f.service.addBookmark(f.viewer, {
      roomId: ROOM_ID,
      kind: 'canvas',
      folderId: f.folder.id,
      canvasId: 'c1',
    });
    const file = await f.service.addBookmark(f.viewer, {
      roomId: ROOM_ID,
      kind: 'file',
      folderId: f.folder.id,
      fileId: 'file1',
    });

    expect(canvas).toMatchObject({ title: 'Roadmap', canvasId: 'c1' });
    expect(file).toMatchObject({ title: 'spec.pdf', fileId: 'file1' });
  });

  it.each(['javascript:alert(1)', 'ftp://example.com', 'not a url'])(
    'refuses the URL %s with INVALID_TARGET',
    async (url) => {
      const f = await fixture();

      await expect(
        f.service.addBookmark(f.viewer, {
          roomId: ROOM_ID,
          kind: 'link',
          folderId: null,
          url,
        })
      ).rejects.toMatchObject({ code: 'INVALID_TARGET' });
    }
  );

  it('refuses a canvas or file from another room with INVALID_TARGET', async () => {
    const f = await fixture();
    f.repo.canvases.push({ id: 'c-other', roomId: OTHER_ROOM_ID, title: 'X' });
    f.repo.canvases.push({ id: 'c-loose', roomId: null, title: 'X' });
    f.repo.files.push({ id: 'f-other', roomId: OTHER_ROOM_ID, name: 'x.pdf' });

    for (const canvasId of ['c-other', 'c-loose', 'missing']) {
      await expect(
        f.service.addBookmark(f.viewer, {
          roomId: ROOM_ID,
          kind: 'canvas',
          folderId: f.folder.id,
          canvasId,
        })
      ).rejects.toMatchObject({ code: 'INVALID_TARGET' });
    }
    await expect(
      f.service.addBookmark(f.viewer, {
        roomId: ROOM_ID,
        kind: 'file',
        folderId: f.folder.id,
        fileId: 'f-other',
      })
    ).rejects.toMatchObject({ code: 'INVALID_TARGET' });
  });

  it('answers NOT_FOUND for a folder that is missing or in another room', async () => {
    const f = await fixture();
    const elsewhere = await f.repo.createFolder({
      ...newFolder('Elsewhere'),
      roomId: OTHER_ROOM_ID,
    });

    for (const folderId of ['missing', elsewhere.id]) {
      await expect(
        f.service.addBookmark(f.viewer, {
          roomId: ROOM_ID,
          kind: 'link',
          folderId,
          url: 'https://example.com/x',
        })
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
  });

  it('refuses a top-level link with TAB_LIMIT_REACHED but still files one in a folder', async () => {
    const f = await fixture();
    await seedFolders(f.repo, FOLDERS_TO_FILL_TABS - 3);

    await expect(
      f.service.addBookmark(f.viewer, {
        roomId: ROOM_ID,
        kind: 'link',
        folderId: null,
        url: 'https://example.com/top',
      })
    ).rejects.toMatchObject({ code: 'TAB_LIMIT_REACHED' });
    await expect(
      f.service.addBookmark(f.viewer, {
        roomId: ROOM_ID,
        kind: 'link',
        folderId: f.folder.id,
        url: 'https://example.com/filed',
      })
    ).resolves.toMatchObject({ folderId: f.folder.id });
  });

  it('refuses with BOOKMARK_LIMIT_REACHED when the room holds the most items', async () => {
    const f = await fixture();
    for (
      let i = f.repo.folders.length + f.repo.bookmarks.length;
      i < MAX_ROOM_BOOKMARKS;
      i++
    ) {
      await f.repo.addBookmark(
        newLink(f.folder.id, `https://example.com/${i}`)
      );
    }

    await expect(
      f.service.addBookmark(f.viewer, {
        roomId: ROOM_ID,
        kind: 'link',
        folderId: f.folder.id,
        url: 'https://example.com/over',
      })
    ).rejects.toMatchObject({ code: 'BOOKMARK_LIMIT_REACHED' });
  });
});

describe('RoomTabsService updateBookmark', () => {
  it('updates the title, emoji, and URL of a link', async () => {
    const f = await fixture();

    const bookmark = await f.service.updateBookmark(f.viewer, {
      bookmarkId: f.topLink.id,
      title: ' Status ',
      emoji: '🚦',
      url: 'https://status.example.com',
    });

    expect(bookmark).toMatchObject({
      title: 'Status',
      emoji: '🚦',
      url: 'https://status.example.com',
    });
  });

  it('refuses a non-http URL with INVALID_TARGET and keeps the old one', async () => {
    const f = await fixture();

    await expect(
      f.service.updateBookmark(f.viewer, {
        bookmarkId: f.topLink.id,
        url: 'javascript:alert(1)',
      })
    ).rejects.toMatchObject({ code: 'INVALID_TARGET' });
    expect(f.repo.bookmarks.find((b) => b.id === f.topLink.id)?.url).toBe(
      'https://example.com/a'
    );
  });

  it('refuses a URL on a canvas bookmark with INVALID_TARGET', async () => {
    const f = await fixture();
    f.repo.canvases.push({ id: 'c1', roomId: ROOM_ID, title: 'Plan' });
    const canvas = await f.service.addBookmark(f.viewer, {
      roomId: ROOM_ID,
      kind: 'canvas',
      folderId: f.folder.id,
      canvasId: 'c1',
    });

    await expect(
      f.service.updateBookmark(f.viewer, {
        bookmarkId: canvas.id,
        url: 'https://example.com',
      })
    ).rejects.toMatchObject({ code: 'INVALID_TARGET' });
  });

  it('answers NOT_FOUND for a bookmark that does not exist', async () => {
    const f = await fixture();

    await expect(
      f.service.updateBookmark(f.viewer, { bookmarkId: 'missing', title: 'X' })
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      f.service.moveBookmark(f.viewer, {
        bookmarkId: 'missing',
        folderId: null,
        position: 0,
      })
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      f.service.removeBookmark(f.viewer, 'missing')
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('RoomTabsService moveBookmark', () => {
  it('moves a bookmark to the target folder and position', async () => {
    const f = await fixture();

    const moved = await f.service.moveBookmark(f.viewer, {
      bookmarkId: f.folderLink.id,
      folderId: f.otherFolder.id,
      position: 3,
    });

    expect(moved).toMatchObject({
      id: f.folderLink.id,
      folderId: f.otherFolder.id,
      position: 3,
    });
    const state = await f.service.get(f.viewer, ROOM_ID);
    expect(state.bookmarks.find((b) => b.id === f.folderLink.id)).toMatchObject(
      {
        folderId: f.otherFolder.id,
        position: 3,
      }
    );
  });

  it('refuses to move a canvas or file to the top level with INVALID_TARGET', async () => {
    const f = await fixture();
    f.repo.canvases.push({ id: 'c1', roomId: ROOM_ID, title: 'Plan' });
    f.repo.files.push({ id: 'file1', roomId: ROOM_ID, name: 'spec.pdf' });
    const canvas = await f.service.addBookmark(f.viewer, {
      roomId: ROOM_ID,
      kind: 'canvas',
      folderId: f.folder.id,
      canvasId: 'c1',
    });
    const file = await f.service.addBookmark(f.viewer, {
      roomId: ROOM_ID,
      kind: 'file',
      folderId: f.folder.id,
      fileId: 'file1',
    });

    for (const bookmarkId of [canvas.id, file.id]) {
      await expect(
        f.service.moveBookmark(f.viewer, {
          bookmarkId,
          folderId: null,
          position: 0,
        })
      ).rejects.toMatchObject({ code: 'INVALID_TARGET' });
    }
    const state = await f.service.get(f.viewer, ROOM_ID);
    expect(state.bookmarks.find((b) => b.id === canvas.id)?.folderId).toBe(
      f.folder.id
    );
    expect(state.bookmarks.find((b) => b.id === file.id)?.folderId).toBe(
      f.folder.id
    );
  });

  it('answers NOT_FOUND for a target folder that is missing', async () => {
    const f = await fixture();

    await expect(
      f.service.moveBookmark(f.viewer, {
        bookmarkId: f.topLink.id,
        folderId: 'missing',
        position: 0,
      })
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('refuses to move a link out of a folder with TAB_LIMIT_REACHED when the tab strip is full', async () => {
    const f = await fixture();
    await seedFolders(f.repo, FOLDERS_TO_FILL_TABS - 3);

    await expect(
      f.service.moveBookmark(f.viewer, {
        bookmarkId: f.folderLink.id,
        folderId: null,
        position: 0,
      })
    ).rejects.toMatchObject({ code: 'TAB_LIMIT_REACHED' });
    const state = await f.service.get(f.viewer, ROOM_ID);
    expect(
      state.bookmarks.find((b) => b.id === f.folderLink.id)?.folderId
    ).toBe(f.folder.id);
  });
});

describe('RoomTabsService Issues tab', () => {
  it('exposes the prefix and preserves issues when the tab is hidden', async () => {
    const f = await fixture();
    f.repo.issuePrefix = 'DES';
    const initial = await f.service.get(f.viewer, ROOM_ID);
    expect(initial.layout.order).toContain('issues');
    await f.service.setLayout(f.viewer, {
      roomId: ROOM_ID,
      order: initial.layout.order,
      hidden: ['issues'],
    });

    const hidden = await f.service.get(f.viewer, ROOM_ID);
    expect(hidden.issuePrefix).toBe('DES');
    expect(hidden.layout.order).toContain('issues');
    expect(hidden.layout.hidden).toEqual(['issues']);
  });

  it('counts a hidden Issues tab toward folder and link tab limits', async () => {
    const f = await fixture();
    f.repo.issuePrefix = 'DES';
    f.repo.layouts.set(ROOM_ID, { order: [], hidden: ['issues'] });
    // The fixture has two folders and one link, plus Messages, Files, and Issues.
    await seedFolders(f.repo, MAX_ROOM_TABS - 6);

    for (const operation of tabOperations.filter(
      ({ name }) =>
        name === 'createFolder' || name === 'addBookmark (top-level link)'
    )) {
      await expect(operation.run(f)).rejects.toMatchObject({
        code: 'TAB_LIMIT_REACHED',
      });
    }
    await expect(
      f.service.moveBookmark(f.viewer, {
        bookmarkId: f.folderLink.id,
        folderId: null,
        position: 0,
      })
    ).rejects.toMatchObject({ code: 'TAB_LIMIT_REACHED' });
    const state = await f.service.get(f.viewer, ROOM_ID);
    expect(state.layout.order).toHaveLength(MAX_ROOM_TABS);
    expect(state.layout.hidden).toEqual(['issues']);
  });

  it('refuses an oversized normalized layout that includes Issues', async () => {
    const f = await fixture();
    f.repo.issuePrefix = 'DES';
    await seedFolders(f.repo, MAX_ROOM_TABS - 5);

    await expect(
      f.service.setLayout(f.viewer, {
        roomId: ROOM_ID,
        order: ['messages'],
        hidden: ['issues'],
      })
    ).rejects.toMatchObject({ code: 'TAB_LIMIT_REACHED' });
  });
});

describe('RoomTabsService removeBookmark', () => {
  it('removes the bookmark', async () => {
    const f = await fixture();

    await f.service.removeBookmark(f.viewer, f.topLink.id);

    expect(f.repo.bookmarks.map((b) => b.id)).toEqual([f.folderLink.id]);
  });
});
