import { isSafeInternalPath } from '@/lib/callback-url';
import { parseRoomPath } from '@/lib/room-path';

/** The page a user last had open in this browser, and the workspace it belongs to. */
export type LastVisit = { workspaceId: string; path: string };

const KEY_PREFIX = 'conduit:last-visit:';

export function parseLastVisit(raw: string | null): LastVisit | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<LastVisit> | null;
    if (
      typeof value?.workspaceId === 'string' &&
      isSafeInternalPath(value.path)
    ) {
      return { workspaceId: value.workspaceId, path: value.path };
    }
  } catch {
    // A malformed entry counts as no visit.
  }
  return null;
}

export function readLastVisit(userId: string): LastVisit | null {
  try {
    return parseLastVisit(localStorage.getItem(KEY_PREFIX + userId));
  } catch {
    return null;
  }
}

export function writeLastVisit(userId: string, visit: LastVisit) {
  try {
    localStorage.setItem(KEY_PREFIX + userId, JSON.stringify(visit));
  } catch {
    // A browser that blocks storage opens the default page every time.
  }
}

/**
 * The page `/` restores: the last one visited in the active workspace. A room that is no longer in the
 * sidebar's lists opens the workspace home instead. A list that failed to load checks nothing.
 */
export function restorePath(
  visit: LastVisit | null,
  activeWorkspaceId: string,
  rooms: { channels: { id: string }[] | null; dms: { id: string }[] | null }
): string | null {
  if (!visit || visit.workspaceId !== activeWorkspaceId) return null;
  if (visit.path === '/' || visit.path.startsWith('/?')) return null;

  const room = parseRoomPath(visit.path);
  const list = room?.kind === 'channel' ? rooms.channels : rooms.dms;
  if (room && list && !list.some(({ id }) => id === room.roomId)) return null;

  return visit.path;
}
