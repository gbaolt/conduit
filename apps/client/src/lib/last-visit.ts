import type { Organization } from '@conduit/contract';

import { isSafeInternalPath } from '@/lib/callback-url';

/** The page a user last had open in this browser, and the workspace it belongs to. */
export type LastVisit = { workspaceId: string; path: string };

/** Where a session with no active workspace opens, as right after sign-in. */
export type SignInEntry =
  | { kind: 'open'; workspace: Organization }
  | { kind: 'choose' }
  | { kind: 'none' };

const KEY_PREFIX = 'conduit:last-visit:';
const ROOM_PATH = /^\/(channels|dms?)\/([^/?]+)/;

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
  // The landing's restore reads what was stored before this load wrote anything.
  readLandingVisit(userId);
  try {
    localStorage.setItem(KEY_PREFIX + userId, JSON.stringify(visit));
  } catch {
    // A browser that blocks storage opens the default page every time.
  }
}

/**
 * One workspace opens. Several open the one last used in this browser, while the user still has it.
 * Otherwise the user chooses on onboarding.
 */
export function signInEntry(
  workspaces: Organization[],
  visit: LastVisit | null
): SignInEntry {
  const [only] = workspaces;
  if (workspaces.length === 1 && only) return { kind: 'open', workspace: only };

  const last = workspaces.find(({ id }) => id === visit?.workspaceId);
  if (last) return { kind: 'open', workspace: last };

  return workspaces.length > 1 ? { kind: 'choose' } : { kind: 'none' };
}

/**
 * The page `/` restores: the last one visited in the active workspace. A room that is no longer in the
 * sidebar's lists opens the workspace home instead. A list that has not loaded checks nothing.
 */
export function restorePath(
  visit: LastVisit | null,
  activeWorkspaceId: string | null | undefined,
  rooms: { channels?: { id: string }[] | null; dms?: { id: string }[] | null }
): string | null {
  if (!visit || visit.workspaceId !== activeWorkspaceId) return null;
  if (visit.path === '/' || visit.path.startsWith('/?')) return null;

  const [, kind, roomId] = ROOM_PATH.exec(visit.path) ?? [];
  const list = kind === 'channels' ? rooms.channels : rooms.dms;
  if (roomId && list && !list.some(({ id }) => id === roomId)) return null;

  return visit.path;
}

let landingEnded = false;
const landingVisits = new Map<string, LastVisit | null>();

function documentPath() {
  const navigation = performance.getEntriesByType('navigation')[0];
  return navigation ? new URL(navigation.name).pathname : null;
}

/**
 * What this browser remembered for the user when the page loaded at `/`. Null when the page loaded
 * elsewhere, as after a sign-in that opens the dashboard in-app, and once the route has left `/`.
 */
export function readLandingVisit(userId: string): LastVisit | null {
  if (typeof window === 'undefined' || landingEnded) return null;
  if (documentPath() !== '/') return null;

  if (!landingVisits.has(userId)) {
    landingVisits.set(userId, readLastVisit(userId));
  }
  return landingVisits.get(userId) ?? null;
}

/** A later visit to `/` in this page opens the workspace home. */
export function endLanding() {
  landingEnded = true;
}

/** Whether the route has not yet left the `/` this page loaded at. */
export function isLanding() {
  return !landingEnded;
}
