import type { Organization } from '@conduit/contract';
import type { QueryClient, QueryKey } from '@tanstack/react-query';

import { prefetchRoom } from '@/features/rooms/lib/prefetch-room';
import { parseRoomPath } from '@/lib/room-path';
import { channelsQuery } from '@/services/channels/queries';
import { dmsQuery } from '@/services/dms/queries';
import { messagesQuery } from '@/services/messages/queries';
import { roomQuery } from '@/services/rooms/queries';
import { membersQuery } from '@/services/workspaces/queries';

/** Where the workspace splash is: hidden, opening the dashboard, switching, or fading out. */
export type WorkspaceTransition =
  | { phase: 'idle' }
  | { phase: 'entering'; progress: number; status: string }
  | {
      phase: 'switching';
      target: Organization;
      progress: number;
      status: string;
      // Once the new workspace's route and room have loaded, its tree mounts under the still-opaque splash.
      opened: boolean;
    }
  | {
      phase: 'exiting';
      target: Organization | null;
      progress: 100;
      status: string;
    };

/** The route the splash opens onto, and the room it shows. `preload` fetches the room beside the route. */
export type Opening = { route: string; roomId?: string; preload: boolean };

// A dev server compiles a route on its first visit, which can take seconds. The splash waits that long, never longer.
const OPEN_TIMEOUT_MS = 10_000;
// The longest the splash waits for the opened page to paint, as in a background tab where frames never run.
const PAINT_TIMEOUT_MS = 120;

export function delay(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

/** Resolves once the browser has painted a frame after this call, so what React just committed is on screen. */
export function nextPaint() {
  const painted = new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });

  return Promise.race([painted, delay(PAINT_TIMEOUT_MS)]);
}

/** From tablet width up, where `/` opens a channel instead of showing the channel list. */
export function isWide() {
  return matchMedia('(min-width: 48rem)').matches;
}

/** `promise`'s value, or `undefined` once `ms` elapses first. */
export function withTimeout<T>(promise: Promise<T>, ms: number) {
  return Promise.race([promise, delay(ms).then(() => undefined)]);
}

/** Resolves once the query has data or an error, or after `timeoutMs`, whichever comes first. */
function waitForQuery(
  queryClient: QueryClient,
  queryKey: QueryKey,
  timeoutMs: number
) {
  return new Promise<void>((resolve) => {
    const isSettled = () => {
      const status = queryClient.getQueryState(queryKey)?.status;

      return status === 'success' || status === 'error';
    };

    if (isSettled()) {
      resolve();
      return;
    }

    const done = () => {
      clearTimeout(timer);
      unsubscribe();
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    const unsubscribe = queryClient.getQueryCache().subscribe(() => {
      if (isSettled()) done();
    });
  });
}

/**
 * Polls until `readPath()` is `target` or a page under it, `isCancelled()` flips, or `timeoutMs` elapses. A list
 * page such as `/dms` can replace itself with one of its rooms before a poll sees it.
 */
async function waitForRoute(
  readPath: () => string,
  target: string,
  timeoutMs: number,
  isCancelled: () => boolean
) {
  const deadline = Date.now() + timeoutMs;
  const reached = () => {
    const path = readPath();
    return path === target || path.startsWith(`${target}/`);
  };

  while (!reached() && Date.now() < deadline && !isCancelled()) {
    await delay(30);
  }
}

/** Waits on the room the page itself loads, from the server's stream or the browser: the room, then its messages. */
async function waitForRoom(queryClient: QueryClient, roomId: string) {
  const { queryKey } = roomQuery(roomId);

  await waitForQuery(queryClient, queryKey, OPEN_TIMEOUT_MS);
  // A room that cannot load never asks for its messages.
  if (queryClient.getQueryState(queryKey)?.status !== 'success') return;
  await waitForQuery(
    queryClient,
    messagesQuery(roomId).queryKey,
    OPEN_TIMEOUT_MS
  );
}

/**
 * Loads the sidebar's channels, DMs and people, from the cache while fresh. `failed` when any did not
 * load: each list renders its own error state, so a failure never traps the viewer on the splash.
 */
export async function loadWorkspaceLists(queryClient: QueryClient) {
  const lists = await withTimeout(
    Promise.all([
      queryClient.fetchQuery(channelsQuery).catch(() => null),
      queryClient.fetchQuery(dmsQuery).catch(() => null),
      queryClient.fetchQuery(membersQuery).catch(() => null),
    ]),
    OPEN_TIMEOUT_MS
  );
  const [channels = null, dms, members] = lists ?? [];

  // channels.list returns full Room records, so seed roomQuery to avoid a second room fetch.
  for (const channel of channels ?? []) {
    const { queryKey } = roomQuery(channel.id);
    if (!queryClient.getQueryData(queryKey)) {
      queryClient.setQueryData(queryKey, channel);
    }
  }

  return { channels, dms: dms ?? null, failed: !channels || !dms || !members };
}

/**
 * What the dashboard opens onto at `path`: the page itself, with the room a conversation route shows. On `/` it is
 * the default channel `DefaultChannelRedirect` opens from tablet width up, and nothing on a phone.
 */
export function enteringOpening(
  path: string,
  channels: { id: string; isDefault: boolean }[] | null
): Opening | undefined {
  // The route is waited on by pathname, which carries no query.
  const route = path.replace(/[?#].*$/, '');
  const room = parseRoomPath(route);
  if (room) return { route, roomId: room.roomId, preload: false };
  if (route !== '/') return { route, preload: false };

  const home = channels?.find((channel) => channel.isDefault);
  if (!home || !isWide()) return undefined;

  return { route: `/channels/${home.id}`, roomId: home.id, preload: true };
}

/** Resolves once `opening`'s route commits, its room loads and the page paints, or after `OPEN_TIMEOUT_MS`. */
export async function waitForOpening(
  queryClient: QueryClient,
  { route, roomId, preload }: Opening,
  readPath: () => string,
  isCancelled: () => boolean
) {
  const room =
    roomId &&
    (preload
      ? withTimeout(prefetchRoom(queryClient, roomId), OPEN_TIMEOUT_MS)
      : waitForRoom(queryClient, roomId));

  await Promise.all([
    waitForRoute(readPath, route, OPEN_TIMEOUT_MS, isCancelled),
    room,
  ]);
  await nextPaint();
}
