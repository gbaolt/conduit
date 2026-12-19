import { describe, expect, it } from 'vitest';

import {
  AddRoomBookmarkInputSchema,
  MAX_ROOM_BOOKMARKS,
  MAX_ROOM_TABS,
  RoomTabKeySchema,
  SetRoomTabLayoutInputSchema,
} from '../../schemas/room-tabs';

import {
  resolveRoomTabItems,
  resolveRoomTabs,
  roomTabLayoutOf,
} from '../room-tabs';

describe('resolveRoomTabs', () => {
  it('keeps the enabled Issues tab in its saved position and hidden state', () => {
    const tabs = resolveRoomTabs({
      roomKind: 'channel',
      issuePrefix: 'DES',
      layout: { order: ['messages', 'issues', 'files'], hidden: ['issues'] },
      canvasIds: [],
      folderIds: [],
      topLevelLinkIds: [],
    });

    expect(tabs).toEqual([
      { key: 'messages', hidden: false },
      { key: 'issues', hidden: true },
      { key: 'files', hidden: false },
    ]);
    expect(roomTabLayoutOf(tabs).hidden).toEqual(['issues']);
    expect(RoomTabKeySchema.parse('issues')).toBe('issues');
  });

  it.each([
    { roomKind: 'channel' as const, issuePrefix: null },
    { roomKind: 'dm' as const, issuePrefix: 'DM' },
    { roomKind: undefined, issuePrefix: 'DES' },
  ])('drops Issues when the room has no channel issue prefix (%j)', (room) => {
    expect(
      resolveRoomTabs({
        ...room,
        layout: { order: ['issues'], hidden: ['issues'] },
        canvasIds: [],
        folderIds: [],
        topLevelLinkIds: [],
      })
    ).toEqual([
      { key: 'messages', hidden: false },
      { key: 'files', hidden: false },
    ]);
  });

  it('adds Issues through the shared item resolver when enabled', () => {
    expect(
      resolveRoomTabItems({
        roomKind: 'channel',
        issuePrefix: 'DES',
        layout: { order: [], hidden: [] },
        roomCanvasIds: [],
        folders: [],
        bookmarks: [],
      })
    ).toEqual([
      { key: 'messages', hidden: false },
      { key: 'files', hidden: false },
      { key: 'issues', hidden: false },
    ]);
  });

  it('places Messages first and never hides it', () => {
    const tabs = resolveRoomTabs({
      layout: {
        order: ['files', 'canvas:c1', 'messages'],
        hidden: ['messages', 'files'],
      },
      canvasIds: ['c1'],
      folderIds: [],
      topLevelLinkIds: [],
    });

    expect(tabs).toEqual([
      { key: 'messages', hidden: false },
      { key: 'files', hidden: true },
      { key: 'canvas:c1', hidden: false },
    ]);
  });

  it('adds Messages and Files & links when missing from the saved order', () => {
    const tabs = resolveRoomTabs({
      layout: { order: ['canvas:c1'], hidden: [] },
      canvasIds: ['c1'],
      folderIds: [],
      topLevelLinkIds: [],
    });

    expect(tabs).toEqual([
      { key: 'messages', hidden: false },
      { key: 'canvas:c1', hidden: false },
      { key: 'files', hidden: false },
    ]);
  });

  it('resolves an empty layout with Messages, Files & links, then canvases, folders, and top-level links', () => {
    const tabs = resolveRoomTabs({
      layout: { order: [], hidden: [] },
      canvasIds: ['c1'],
      folderIds: ['f1'],
      topLevelLinkIds: ['l1'],
    });

    expect(tabs).toEqual([
      { key: 'messages', hidden: false },
      { key: 'files', hidden: false },
      { key: 'canvas:c1', hidden: false },
      { key: 'folder:f1', hidden: false },
      { key: 'link:l1', hidden: false },
    ]);
  });

  it('drops unknown and stale keys from the saved order', () => {
    const tabs = resolveRoomTabs({
      layout: {
        order: [
          'messages',
          'canvas:deleted',
          'folder:deleted',
          'link:deleted',
          'files',
        ],
        hidden: ['canvas:deleted'],
      },
      canvasIds: [],
      folderIds: [],
      topLevelLinkIds: [],
    });

    expect(tabs).toEqual([
      { key: 'messages', hidden: false },
      { key: 'files', hidden: false },
    ]);
  });

  it('appends new canvases, folders, and top-level links after saved tabs', () => {
    const tabs = resolveRoomTabs({
      layout: {
        order: ['messages', 'folder:f1', 'files'],
        hidden: [],
      },
      canvasIds: ['c1', 'c2'],
      folderIds: ['f1', 'f2'],
      topLevelLinkIds: ['l1'],
    });

    expect(tabs).toEqual([
      { key: 'messages', hidden: false },
      { key: 'folder:f1', hidden: false },
      { key: 'files', hidden: false },
      { key: 'canvas:c1', hidden: false },
      { key: 'canvas:c2', hidden: false },
      { key: 'folder:f2', hidden: false },
      { key: 'link:l1', hidden: false },
    ]);
  });

  it('removes a canvas from the strip once it is filed into a folder', () => {
    const tabs = resolveRoomTabs({
      layout: {
        order: ['messages', 'files', 'canvas:filed', 'canvas:top', 'folder:f1'],
        hidden: [],
      },
      // Filed canvases are excluded from top-level canvasIds.
      canvasIds: ['top'],
      folderIds: ['f1'],
      topLevelLinkIds: [],
    });

    expect(tabs).toEqual([
      { key: 'messages', hidden: false },
      { key: 'files', hidden: false },
      { key: 'canvas:top', hidden: false },
      { key: 'folder:f1', hidden: false },
    ]);
  });

  it('deduplicates repeated keys in layout.order and input ID lists', () => {
    const tabs = resolveRoomTabs({
      layout: {
        order: ['messages', 'files', 'files', 'canvas:c1', 'canvas:c1'],
        hidden: ['canvas:c1'],
      },
      canvasIds: ['c1', 'c1'],
      folderIds: ['f1', 'f1'],
      topLevelLinkIds: ['l1', 'l1'],
    });

    expect(tabs).toEqual([
      { key: 'messages', hidden: false },
      { key: 'files', hidden: false },
      { key: 'canvas:c1', hidden: true },
      { key: 'folder:f1', hidden: false },
      { key: 'link:l1', hidden: false },
    ]);
  });

  it('preserves hidden state for Files & links even when added by fallback', () => {
    const tabs = resolveRoomTabs({
      layout: {
        order: ['messages'],
        hidden: ['files'],
      },
      canvasIds: [],
      folderIds: [],
      topLevelLinkIds: [],
    });

    expect(tabs).toEqual([
      { key: 'messages', hidden: false },
      { key: 'files', hidden: true },
    ]);
  });
});

describe('room-tabs schemas and limits', () => {
  it('enforces the 15-tab limit on SetRoomTabLayoutInputSchema', () => {
    expect(MAX_ROOM_TABS).toBe(15);
    expect(MAX_ROOM_BOOKMARKS).toBe(100);

    const fifteen = Array.from({ length: MAX_ROOM_TABS }, (_, i) =>
      i === 0 ? 'messages' : i === 1 ? 'files' : `link:l${i}`
    );
    expect(
      SetRoomTabLayoutInputSchema.safeParse({
        roomId: 'r1',
        order: fifteen,
        hidden: [],
      }).success
    ).toBe(true);

    expect(
      SetRoomTabLayoutInputSchema.safeParse({
        roomId: 'r1',
        order: [...fifteen, 'link:overflow'],
        hidden: [],
      }).success
    ).toBe(false);
  });

  it('validates RoomTabKey format', () => {
    expect(RoomTabKeySchema.safeParse('messages').success).toBe(true);
    expect(RoomTabKeySchema.safeParse('files').success).toBe(true);
    expect(RoomTabKeySchema.safeParse('canvas:abc').success).toBe(true);
    expect(RoomTabKeySchema.safeParse('folder:abc').success).toBe(true);
    expect(RoomTabKeySchema.safeParse('link:abc').success).toBe(true);

    expect(RoomTabKeySchema.safeParse('canvas:').success).toBe(false);
    expect(RoomTabKeySchema.safeParse('unknown:abc').success).toBe(false);
    expect(RoomTabKeySchema.safeParse('').success).toBe(false);
  });

  it('enforces target fields and http/https URLs on AddRoomBookmarkInputSchema', () => {
    expect(
      AddRoomBookmarkInputSchema.safeParse({
        roomId: 'r1',
        kind: 'link',
        url: 'https://example.com/docs',
      }).success
    ).toBe(true);

    expect(
      AddRoomBookmarkInputSchema.safeParse({
        roomId: 'r1',
        kind: 'link',
        url: 'javascript:alert(1)',
      }).success
    ).toBe(false);

    expect(
      AddRoomBookmarkInputSchema.safeParse({
        roomId: 'r1',
        kind: 'link',
      }).success
    ).toBe(false);

    expect(
      AddRoomBookmarkInputSchema.safeParse({
        roomId: 'r1',
        kind: 'canvas',
        folderId: 'f1',
        canvasId: 'c1',
      }).success
    ).toBe(true);

    expect(
      AddRoomBookmarkInputSchema.safeParse({
        roomId: 'r1',
        kind: 'canvas',
        folderId: null,
        canvasId: 'c1',
      }).success
    ).toBe(false);

    expect(
      AddRoomBookmarkInputSchema.safeParse({
        roomId: 'r1',
        kind: 'file',
        folderId: 'f1',
        fileId: 'file1',
      }).success
    ).toBe(true);

    expect(
      AddRoomBookmarkInputSchema.safeParse({
        roomId: 'r1',
        kind: 'file',
        folderId: null,
        fileId: 'file1',
      }).success
    ).toBe(false);
  });
});

describe('resolveRoomTabItems', () => {
  it('leaves out filed canvases and links inside folders', () => {
    const tabs = resolveRoomTabItems({
      layout: { order: [], hidden: ['folder:f1'] },
      roomCanvasIds: ['c1', 'c2'],
      folders: [{ id: 'f1' }],
      bookmarks: [
        { id: 'b1', folderId: 'f1', canvasId: 'c2' },
        { id: 'b2', folderId: 'f1', canvasId: null },
        { id: 'b3', folderId: null, canvasId: null },
      ],
    });

    expect(tabs).toEqual([
      { key: 'messages', hidden: false },
      { key: 'files', hidden: false },
      { key: 'canvas:c1', hidden: false },
      { key: 'folder:f1', hidden: true },
      { key: 'link:b3', hidden: false },
    ]);
  });
});

describe('roomTabLayoutOf', () => {
  it('keeps the order and lists the hidden keys', () => {
    expect(
      roomTabLayoutOf([
        { key: 'messages', hidden: false },
        { key: 'link:b1', hidden: true },
        { key: 'files', hidden: false },
      ])
    ).toEqual({ order: ['messages', 'link:b1', 'files'], hidden: ['link:b1'] });
  });
});
