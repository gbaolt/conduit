import type { RoomBookmark, RoomFolder } from '@conduit/contract';

import { formatSharedOn } from '@/lib/format';

import { sharedByLine } from './room-library';

/** The bookmarks filed in `folderId`, in their saved order. */
export function folderItems(
  bookmarks: readonly RoomBookmark[],
  folderId: string
): RoomBookmark[] {
  return bookmarks
    .filter((bookmark) => bookmark.folderId === folderId)
    .sort((a, b) => a.position - b.position);
}

/** "figma.com" from "https://www.figma.com/file/…", or the address itself when it does not parse. */
export function linkDomain(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** A folder item's second line: a link's site, or who filed a canvas or file and when. */
export function folderItemSubtitle(bookmark: RoomBookmark) {
  if (bookmark.kind === 'link' && bookmark.url) return linkDomain(bookmark.url);
  return bookmark.createdBy
    ? sharedByLine(bookmark.createdBy.name, bookmark.createdAt)
    : `Shared on ${formatSharedOn(bookmark.createdAt)}`;
}

/**
 * Where a folder item can move: to its own tab when the viewer may edit tabs and the item is a link, and into
 * every other folder. A canvas or file only lives in a folder.
 */
export function folderItemMoveTargets(
  bookmark: RoomBookmark,
  folders: readonly RoomFolder[],
  canEditTabs: boolean
): { folderId: string | null; label: string }[] {
  return [
    ...(canEditTabs && bookmark.kind === 'link'
      ? [{ folderId: null, label: 'Its own tab' }]
      : []),
    ...folders
      .filter((folder) => folder.id !== bookmark.folderId)
      .map((folder) => ({ folderId: folder.id, label: folder.name })),
  ];
}
