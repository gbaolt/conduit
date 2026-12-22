'use client';

import type { WorkspaceMember } from '@conduit/contract';
import { useQuery } from '@tanstack/react-query';

import { roomMembersQuery, roomQuery } from '@/services/rooms/queries';
import { useWorkspaceMembers } from '@/services/workspaces/hooks';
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

/**
 * The member an issue card assigns. Uses `assigneeId` from the message's issue relation so two members with the
 * same name still resolve to the right picture. Falls back to a unique name match only when no id was sent.
 */
export function useIssueCardAssignee(
  assigneeId: string | null | undefined,
  name: string | null
) {
  const { data: members } = useWorkspaceMembers();
  if (assigneeId) {
    return members?.find((member) => member.userId === assigneeId);
  }
  if (!name) return undefined;
  const matches = members?.filter((member) => member.name === name);
  return matches?.length === 1 ? matches[0] : undefined;
}
