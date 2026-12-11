import { orpc } from '@/lib/orpc';

/** A channel's tab layout, folders, and bookmarks. */
export const roomTabsQuery = (roomId: string) =>
  orpc.roomTabs.get.queryOptions({ input: { roomId } });
