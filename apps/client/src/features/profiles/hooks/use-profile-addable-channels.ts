'use client';

import { canChannel, type Profile } from '@conduit/contract';
import { useQuery } from '@tanstack/react-query';

import { channelsQuery } from '@/services/channels/queries';
import { useWorkspaceRole } from '@/services/workspaces/hooks';

/** The viewer's channels they can add this person to: those the person is not already in. */
export function useProfileAddableChannels(profile: Profile | undefined) {
  const role = useWorkspaceRole();
  const { data: channels = [] } = useQuery(channelsQuery);
  if (!profile) return [];

  const shared = new Set(profile.channels.map((channel) => channel.id));
  return channels.filter(
    (channel) =>
      !channel.archivedAt &&
      channel.membership &&
      !shared.has(channel.id) &&
      canChannel('addMembers', role, channel)
  );
}
