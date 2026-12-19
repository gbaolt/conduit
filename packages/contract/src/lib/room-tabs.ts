import type { RoomTabKey, RoomTabLayout } from '@/schemas/room-tabs';

export type ResolvedRoomTab = {
  key: RoomTabKey;
  hidden: boolean;
};

export type ResolveRoomTabsInput = {
  layout: RoomTabLayout;
  roomKind?: 'channel' | 'dm';
  issuePrefix?: string | null;
  /** Top-level canvas IDs in the room (excluding canvases filed inside folders). */
  canvasIds: string[];
  folderIds: string[];
  topLevelLinkIds: string[];
};

/**
 * Resolves a room's saved tab layout against its current canvases, folders, and top-level links.
 *
 * Invariants:
 * - `'messages'` is always first and never hidden.
 * - `'files'` is always present (hideable, never dropped).
 * - `'issues'` is present only for a channel with an issue prefix, and can be hidden.
 * - Unknown keys in `layout.order` (including deleted items or canvases filed into folders) are dropped.
 * - New canvases, folders, and top-level links not yet in `layout.order` are appended.
 */
export function resolveRoomTabs(
  input: ResolveRoomTabsInput
): ResolvedRoomTab[] {
  const { layout, canvasIds, folderIds, topLevelLinkIds } = input;

  const canonical: RoomTabKey[] = [
    'files',
    ...(input.roomKind === 'channel' && input.issuePrefix
      ? ['issues' as const]
      : []),
    ...canvasIds.map((id): RoomTabKey => `canvas:${id}`),
    ...folderIds.map((id): RoomTabKey => `folder:${id}`),
    ...topLevelLinkIds.map((id): RoomTabKey => `link:${id}`),
  ];

  const valid = new Set<RoomTabKey>(canonical);
  const hidden = new Set<RoomTabKey>(layout.hidden);
  const seen = new Set<RoomTabKey>(['messages']);
  const result: ResolvedRoomTab[] = [{ key: 'messages', hidden: false }];

  for (const key of layout.order) {
    if (seen.has(key) || !valid.has(key)) continue;
    seen.add(key);
    result.push({ key, hidden: hidden.has(key) });
  }

  for (const key of canonical) {
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ key, hidden: hidden.has(key) });
  }

  return result;
}

/** The parts of a room's folders and bookmarks that decide which of them are tabs. */
export type RoomTabItems = {
  layout: RoomTabLayout;
  roomKind?: 'channel' | 'dm';
  issuePrefix?: string | null;
  /** Every canvas in the room, filed or not. */
  roomCanvasIds: readonly string[];
  folders: readonly { id: string }[];
  bookmarks: readonly {
    id: string;
    folderId: string | null;
    canvasId: string | null;
  }[];
};

/**
 * The room's tabs from its items. Folders and top-level links are tabs, and so are canvases not filed into a
 * folder. The server and the client both resolve tabs through this.
 */
export function resolveRoomTabItems(items: RoomTabItems): ResolvedRoomTab[] {
  const filed = new Set(
    items.bookmarks.flatMap((bookmark) =>
      bookmark.folderId !== null && bookmark.canvasId ? [bookmark.canvasId] : []
    )
  );
  return resolveRoomTabs({
    layout: items.layout,
    roomKind: items.roomKind,
    issuePrefix: items.issuePrefix,
    canvasIds: items.roomCanvasIds.filter((id) => !filed.has(id)),
    folderIds: items.folders.map((folder) => folder.id),
    topLevelLinkIds: items.bookmarks
      .filter((bookmark) => bookmark.folderId === null)
      .map((bookmark) => bookmark.id),
  });
}

/** The layout that saves `tabs` in their order, with their hidden flags. */
export function roomTabLayoutOf(
  tabs: readonly ResolvedRoomTab[]
): RoomTabLayout {
  return {
    order: tabs.map((tab) => tab.key),
    hidden: tabs.filter((tab) => tab.hidden).map((tab) => tab.key),
  };
}
