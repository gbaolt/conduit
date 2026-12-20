import {
  type Canvas,
  resolveRoomTabItems,
  type RoomBookmark,
  type RoomFolder,
  type RoomKind,
  type RoomTabKey,
  type RoomTabsState,
} from '@conduit/contract';

/** One tab of a room with what it shows: Messages, Files & links, Issues, a canvas, a folder, or a top-level link. */
export type RoomTabRow = { key: RoomTabKey; hidden: boolean } & (
  | { kind: 'messages' }
  | { kind: 'files' }
  | { kind: 'issues'; prefix: string }
  | { kind: 'canvas'; canvas: Canvas }
  | { kind: 'folder'; folder: RoomFolder }
  | { kind: 'link'; bookmark: RoomBookmark }
);

/**
 * The room's tabs, as `resolveRoomTabItems` decides them, each joined to the item it shows. `canvases` is the
 * room's live canvas list, so a deleted canvas is never a tab. Issues is a tab only once `roomKind` says the room
 * is a channel.
 */
export function roomTabRows(
  state: RoomTabsState,
  canvases: Canvas[],
  roomKind?: RoomKind
): RoomTabRow[] {
  const canvasById = new Map(canvases.map((canvas) => [canvas.id, canvas]));
  const folderById = new Map(
    state.folders.map((folder) => [folder.id, folder])
  );
  const linkById = new Map(
    state.bookmarks.map((bookmark) => [bookmark.id, bookmark])
  );
  const tabs = resolveRoomTabItems({
    ...state,
    roomKind,
    roomCanvasIds: [...canvasById.keys()],
  });

  return tabs.flatMap(({ key, hidden }): RoomTabRow[] => {
    if (key === 'messages') return [{ key, hidden, kind: 'messages' }];
    if (key === 'files') return [{ key, hidden, kind: 'files' }];
    if (key === 'issues')
      return state.issuePrefix
        ? [{ key, hidden, kind: 'issues', prefix: state.issuePrefix }]
        : [];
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
    case 'issues':
      return 'Issues';
    case 'canvas':
      return row.canvas.title.trim() || 'Untitled';
    case 'folder':
      return row.folder.name;
    case 'link':
      return row.bookmark.title;
  }
}
