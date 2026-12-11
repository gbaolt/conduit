import {
  type Canvas,
  resolveRoomTabs,
  type RoomBookmark,
  type RoomFolder,
  type RoomTabKey,
  type RoomTabLayout,
  type RoomTabsState,
} from '@conduit/contract';

/** One tab of a room with what it shows: Messages, Files & links, a canvas, a folder, or a top-level link. */
export type RoomTabRow = { key: RoomTabKey; hidden: boolean } & (
  | { kind: 'messages' }
  | { kind: 'files' }
  | { kind: 'canvas'; canvas: Canvas }
  | { kind: 'folder'; folder: RoomFolder }
  | { kind: 'link'; bookmark: RoomBookmark }
);

/**
 * The room's tabs in `resolveRoomTabs` order. A canvas filed into a folder lives in that folder, so it is not a
 * tab, and a link is a tab only when it sits outside every folder. This matches what the server resolves.
 */
export function roomTabRows(
  state: RoomTabsState,
  canvases: Canvas[]
): RoomTabRow[] {
  const filed = new Set(
    state.bookmarks.flatMap((bookmark) =>
      bookmark.folderId !== null && bookmark.canvasId ? [bookmark.canvasId] : []
    )
  );
  const canvasById = new Map(
    canvases
      .filter((canvas) => !filed.has(canvas.id))
      .map((canvas) => [canvas.id, canvas])
  );
  const folderById = new Map(
    state.folders.map((folder) => [folder.id, folder])
  );
  const linkById = new Map(
    state.bookmarks
      .filter((bookmark) => bookmark.folderId === null)
      .map((bookmark) => [bookmark.id, bookmark])
  );

  const tabs = resolveRoomTabs({
    layout: state.layout,
    canvasIds: [...canvasById.keys()],
    folderIds: [...folderById.keys()],
    topLevelLinkIds: [...linkById.keys()],
  });

  return tabs.flatMap(({ key, hidden }): RoomTabRow[] => {
    if (key === 'messages') return [{ key, hidden, kind: 'messages' }];
    if (key === 'files') return [{ key, hidden, kind: 'files' }];
    const [prefix, id = ''] = splitKey(key);
    if (prefix === 'canvas') {
      const canvas = canvasById.get(id);
      return canvas ? [{ key, hidden, kind: 'canvas', canvas }] : [];
    }
    if (prefix === 'folder') {
      const folder = folderById.get(id);
      return folder ? [{ key, hidden, kind: 'folder', folder }] : [];
    }
    const bookmark = linkById.get(id);
    return bookmark ? [{ key, hidden, kind: 'link', bookmark }] : [];
  });
}

function splitKey(key: RoomTabKey) {
  const colon = key.indexOf(':');
  return [key.slice(0, colon), key.slice(colon + 1)] as const;
}

/** The layout that saves `rows` in their order, with their hidden flags. */
export function roomTabLayoutOf(
  rows: Pick<RoomTabRow, 'key' | 'hidden'>[]
): RoomTabLayout {
  return {
    order: rows.map((row) => row.key),
    hidden: rows.filter((row) => row.hidden).map((row) => row.key),
  };
}

/** Messages is always first and always shown. Files & links can be hidden but stays. The rest can go. */
export const roomTabCan = {
  move: (row: RoomTabRow) => row.kind !== 'messages',
  hide: (row: RoomTabRow) => row.kind !== 'messages',
  delete: (row: RoomTabRow) =>
    row.kind === 'folder' ||
    row.kind === 'link' ||
    (row.kind === 'canvas' && row.canvas.access.delete),
};

export function roomTabTitle(row: RoomTabRow) {
  switch (row.kind) {
    case 'messages':
      return 'Messages';
    case 'files':
      return 'Files & links';
    case 'canvas':
      return row.canvas.title.trim() || 'Untitled';
    case 'folder':
      return row.folder.name;
    case 'link':
      return row.bookmark.title;
  }
}
