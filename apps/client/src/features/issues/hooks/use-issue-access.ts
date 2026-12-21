'use client';

import { canChannel } from '@conduit/contract';
import { useQuery } from '@tanstack/react-query';

import { roomQuery } from '@/services/rooms/queries';
import { useWorkspaceRole } from '@/services/workspaces/hooks';

/** What the viewer may do to a channel's issues. An archived channel is read only, and `canChannel` already refuses it. */
export function useIssueAccess(roomId: string) {
  const role = useWorkspaceRole();
  const { data: room } = useQuery(roomQuery(roomId));

  return {
    room,
    archived: Boolean(room?.archivedAt),
    canEdit: room ? canChannel('sendMessage', role, room) : false,
  };
}
