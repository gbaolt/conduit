import type { QueryClient } from '@tanstack/react-query';

import { roomCanvasesQuery } from '@/services/canvases/queries';
import { messagesQuery, pinnedQuery } from '@/services/messages/queries';
import { roomTabsQuery } from '@/services/room-tabs/queries';
import { roomMembersQuery, roomQuery } from '@/services/rooms/queries';

/**
 * What a conversation page reads before its first message shows: the room, its newest messages, its
 * canvases and saved tab order, its members, and its pins. The draft is left to the browser: `draftQuery` keeps no cache
 * time, so a server copy would be dropped before it could be sent.
 */
export function prefetchRoom(client: QueryClient, roomId: string) {
  return Promise.all([
    client.prefetchQuery(roomQuery(roomId)),
    client.prefetchInfiniteQuery(messagesQuery(roomId)),
    client.prefetchQuery(roomCanvasesQuery(roomId)),
    client.prefetchQuery(roomTabsQuery(roomId)),
    client.prefetchQuery(roomMembersQuery(roomId)),
    client.prefetchQuery(pinnedQuery(roomId)),
  ]);
}
