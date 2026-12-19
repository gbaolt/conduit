'use client';

import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { useIsClient } from '@/hooks/use-is-client';
import { sessionQuery } from '@/services/auth/queries';

import { useWorkspace } from '../context/workspace-provider';
import { useWorkspaceSplash } from '../hooks/use-workspace-splash';

/**
 * Unmounts the active workspace tree during a switch so stale room queries never refetch against the new
 * workspace. It mounts the new one once its route opens, while the splash still covers it, so the long first
 * render of the dashboard finishes before the splash starts to fade. It also keeps the tree unmounted in the
 * browser while the session has no active workspace, as right after sign-in, since every workspace query fails
 * without one. The server still renders it, so Next can validate the route's instant navigation.
 */
export function WorkspaceSplashGate({ children }: { children: ReactNode }) {
  const switching = useWorkspaceSplash(
    (state) => state.phase === 'switching' && !state.opened
  );
  const isClient = useIsClient();
  const { activeWorkspace, isPending } = useWorkspace();
  const { data: session } = useQuery(sessionQuery);
  // Until Better Auth loads the active workspace, the session the server rendered says whether there is one.
  const hasActiveWorkspace =
    activeWorkspace !== null ||
    (isPending && !!session?.session.activeOrganizationId);

  if (switching || (isClient && !hasActiveWorkspace)) return null;

  return children;
}
