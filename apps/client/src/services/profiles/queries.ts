import type { QueryClient } from '@tanstack/react-query';

import { orpc } from '@/lib/orpc';

export const profileQuery = (userId: string) =>
  orpc.profiles.get.queryOptions({ input: { userId } });

/**
 * A profile joins the channels, issues and files the viewer shares with someone. Call this wherever a change to a
 * room, its members or its issues refreshes the lists they come from.
 */
export const invalidateProfiles = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({ queryKey: orpc.profiles.key() });
