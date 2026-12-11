import type { RoomLibraryFilter, RoomLibrarySort } from '@conduit/contract';

import { orpc } from '@/lib/orpc';

/** Every library page of one room, for invalidating after its files, canvases, or links change. */
export const roomLibraryKey = (roomId: string) =>
  ['room-library', roomId] as const;

/** Pages of a room's files, canvases, and links. A blank query is left out, so it shares a cache entry with none. */
export const roomLibraryQuery = ({
  roomId,
  filter,
  query,
  sort,
}: {
  roomId: string;
  filter: RoomLibraryFilter;
  query: string;
  sort: RoomLibrarySort;
}) => {
  const search = query.trim() || undefined;
  return orpc.roomLibrary.list.infiniteOptions({
    input: (cursor: string | undefined) => ({
      roomId,
      filter,
      query: search,
      sort,
      cursor,
    }),
    queryKey: [...roomLibraryKey(roomId), filter, sort, search ?? ''],
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    // Messages add and remove items without invalidating this key, so each visit refetches.
    staleTime: 0,
  });
};
