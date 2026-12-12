import type {
  Canvas,
  RoomBookmark,
  RoomFolder,
  RoomTabsState,
} from '@conduit/contract';

export function canvas(id: string, patch: Partial<Canvas> = {}): Canvas {
  return {
    id,
    organizationId: 'o1',
    roomId: 'r1',
    roomKind: 'channel',
    roomName: 'general',
    title: `Canvas ${id}`,
    icon: null,
    coverPreset: null,
    createdById: null,
    updatedByName: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    access: { edit: true, comment: true, manageSharing: true, delete: true },
    ...patch,
  };
}

export function folder(id: string, name = `Folder ${id}`): RoomFolder {
  return { id, roomId: 'r1', name, createdAt: new Date(0) };
}

export function link(
  id: string,
  patch: Partial<RoomBookmark> = {}
): RoomBookmark {
  return {
    id,
    roomId: 'r1',
    folderId: null,
    kind: 'link',
    title: `Link ${id}`,
    emoji: null,
    url: `https://example.com/${id}`,
    canvasId: null,
    fileId: null,
    position: 0,
    createdBy: null,
    createdAt: new Date(0),
    ...patch,
  };
}

export function tabsState(patch: Partial<RoomTabsState> = {}): RoomTabsState {
  return {
    layout: { order: [], hidden: [] },
    folders: [],
    bookmarks: [],
    ...patch,
  };
}
