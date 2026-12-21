'use client';

import type { WorkspaceMember } from '@conduit/contract';
import { useQuery } from '@tanstack/react-query';

import { roomMembersQuery, roomQuery } from '@/services/rooms/queries';
import { membersQuery } from '@/services/workspaces/queries';

export const activeMembers = (members: WorkspaceMember[]) =>
  members.filter((member) => member.status === 'active');

export function useIssueMembers(roomId: string) {
  const { data: room } = useQuery(roomQuery(roomId));
  const isPublic = room?.visibility === 'public';

  const workspace = useQuery({
    ...membersQuery,
    enabled: isPublic,
    select: activeMembers,
  });

  const channel = useQuery({
    ...roomMembersQuery(roomId),
    enabled: !!room && !isPublic,
  });

  return isPublic ? workspace.data : channel.data;
}

export function useIssueMember(roomId: string, userId: string | null) {
  const members = useIssueMembers(roomId);
  return userId
    ? members?.find((member) => member.userId === userId)
    : undefined;
}
