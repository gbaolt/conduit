'use client';

// The whole query is stored as-is, so no single nuqs parser applies.
// eslint-disable-next-line no-restricted-imports
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';

import { clearLandingRestore, useLandingRestore } from '@/lib/landing-restore';
import { writeLastVisit } from '@/lib/last-visit';

import { useWorkspaceSplash } from './use-workspace-splash';

/**
 * Remembers the page the user has open in the active workspace, for `/` to restore on a later load and
 * sign-in to reopen the workspace. Pages under the splash are skipped: a switch passes through routes of
 * the workspace it leaves. Nothing is recorded until the landing's restore has read the previous visit.
 */
export function useRecordLastVisit(
  userId: string | undefined,
  workspaceId: string | undefined
) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const settled = useWorkspaceSplash((state) => state.phase === 'idle');
  const restorePending = useLandingRestore() === 'pending';

  useEffect(() => {
    if (pathname !== '/') clearLandingRestore();
  }, [pathname]);

  useEffect(() => {
    if (!userId || !workspaceId || !settled || restorePending) return;
    writeLastVisit(userId, {
      workspaceId,
      path: search ? `${pathname}?${search}` : pathname,
    });
  }, [userId, workspaceId, settled, restorePending, pathname, search]);
}
