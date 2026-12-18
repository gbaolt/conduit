'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

import { endLanding, writeLastVisit } from '@/lib/last-visit';

import { useWorkspaceSplash } from './use-workspace-splash';

/**
 * Remembers the page the user has open in the active workspace, for `/` to restore on a later load and
 * sign-in to reopen the workspace. Pages under the splash are skipped: a switch passes through routes of
 * the workspace it leaves.
 */
export function useRecordLastVisit(
  userId: string | undefined,
  workspaceId: string | undefined
) {
  const pathname = usePathname();
  const settled = useWorkspaceSplash((state) => state.phase === 'idle');

  useEffect(() => {
    if (pathname !== '/') endLanding();
  }, [pathname]);

  useEffect(() => {
    if (!userId || !workspaceId || !settled) return;
    writeLastVisit(userId, {
      workspaceId,
      path: pathname + window.location.search,
    });
  }, [userId, workspaceId, settled, pathname]);
}
