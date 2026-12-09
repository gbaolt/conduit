import type { RoomTabKey, RoomTabLayout } from '@/schemas/room-tabs';

export type ResolvedRoomTab = {
  key: RoomTabKey;
  hidden: boolean;
};

export type ResolveRoomTabsInput = {
  layout: RoomTabLayout;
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
 * - Unknown keys in `layout.order` (including deleted items or canvases filed into folders) are dropped.
 * - New canvases, folders, and top-level links not yet in `layout.order` are appended.
 */
export function resolveRoomTabs(
  input: ResolveRoomTabsInput
): ResolvedRoomTab[] {
  const { layout, canvasIds, folderIds, topLevelLinkIds } = input;

  const canonical: RoomTabKey[] = [
    'files',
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
