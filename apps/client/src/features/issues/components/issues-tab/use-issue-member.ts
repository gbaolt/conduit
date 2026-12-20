import { useQuery } from '@tanstack/react-query';

import { roomMembersQuery } from '@/services/rooms/queries';

/** A channel member by user id, from the cached member list. Undefined while it loads or when the user left. */
export function useIssueMember(roomId: string, userId: string | null) {
  const { data } = useQuery({
    ...roomMembersQuery(roomId),
    select: (members) => members.find((member) => member.userId === userId),
  });
  return userId ? data : undefined;
}
