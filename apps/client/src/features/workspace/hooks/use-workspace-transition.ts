'use client';

import type { Organization } from '@conduit/contract';
import { toast } from '@conduit/ui/components/toast';
import { useQueryClient } from '@tanstack/react-query';
import type { Route } from 'next';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import {
  endLanding,
  readLandingVisit,
  readLastVisit,
  restorePath,
  signInEntry,
} from '@/lib/last-visit';
import {
  clearWorkspaceCache,
  fetchActiveWorkspaceId,
  useSwitchWorkspace,
} from '@/services/workspaces/hooks';

import {
  markWorkspaceBooted,
  readWorkspaceEntry,
} from '../lib/workspace-entry';
import {
  readSplash,
  SPLASH_IDLE,
  writeSplash,
} from '../lib/workspace-splash-store';
import {
  delay,
  enteringOpening,
  isWide,
  loadWorkspaceLists,
  nextPaint,
  type Opening,
  waitForOpening,
  type WorkspaceTransition,
} from '../lib/workspace-transition';

const ENTERING: WorkspaceTransition = {
  phase: 'entering',
  progress: 45,
  status: 'Preparing workspace',
};

/**
 * Drives the workspace splash. On a first open or a hard reload it covers the dashboard until the sidebar's
 * lists and the room it opens onto have loaded; a cached reload or an in-app return opens straight onto the
 * page (see `readWorkspaceEntry`). It covers every switch while the old workspace's cache is dropped and the
 * new one's lists and default channel are fetched. A viewer with no active workspace, as right after sign-in,
 * gets their only workspace or the one they last used in this browser, as a switch, or else chooses on onboarding.
 */
export function useWorkspaceTransition({
  activeWorkspace,
  isActivePending,
  workspaces,
  userId,
}: {
  activeWorkspace: Organization | null;
  isActivePending: boolean;
  workspaces: Organization[];
  userId: string | undefined;
}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const { mutateAsync: setActive } = useSwitchWorkspace();
  const [entry] = useState(readWorkspaceEntry);
  // Each flow takes a ticket, so a stale flow's steps never move the splash of a newer one.
  const ticket = useRef(0);
  const entered = useRef(false);
  const pathnameRef = useRef(pathname);
  const activeId = activeWorkspace?.id;

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    if (entry === 'splash') writeSplash(ENTERING);
  }, [entry]);

  const settle = () => {
    writeSplash(SPLASH_IDLE);
    markWorkspaceBooted();
  };

  // The splash ends itself once its fade has finished on screen (see WorkspaceSplash).
  const finish = (target: Organization | null, id: number) => {
    if (ticket.current !== id) return;
    markWorkspaceBooted();
    writeSplash({ phase: 'exiting', target, progress: 100, status: 'Ready' });
  };

  const open = (opening: Opening, id: number) =>
    waitForOpening(
      queryClient,
      opening,
      () => pathnameRef.current,
      () => ticket.current !== id
    );

  // The dashboard stays mounted under the splash, so the page loads and renders before the splash fades.
  const enter = async (workspace: Organization) => {
    const id = ++ticket.current;
    const step = (progress: number, status: string) => {
      if (ticket.current === id) {
        writeSplash({ phase: 'entering', progress, status });
      }
    };

    // Settings pages sit outside the workspace layout and load their own data.
    if (!pathnameRef.current.startsWith('/settings')) {
      step(72, 'Loading channels & people');
      const { channels, dms } = await loadWorkspaceLists(queryClient);
      const restore =
        userId &&
        restorePath(readLandingVisit(userId), workspace.id, { channels, dms });
      const opening = enteringOpening(
        pathnameRef.current,
        channels,
        restore || null
      );
      if (opening) {
        step(92, 'Opening workspace');
        await open(opening, id);
      }
    }
    finish(workspace, id);
  };

  const switchWorkspace = (target: Organization) => {
    if (target.id === activeId || readSplash().phase === 'switching') return;

    const id = ++ticket.current;
    const step = (progress: number, status: string, opened = false) => {
      if (ticket.current === id) {
        writeSplash({ phase: 'switching', target, progress, status, opened });
      }
    };

    void (async () => {
      try {
        step(18, 'Switching workspace');
        // Let WorkspaceSplashGate unmount the previous workspace before active org changes.
        await delay(0);
        await setActive(target.id);
        step(48, 'Clearing previous workspace');
        await clearWorkspaceCache(queryClient);
        step(72, 'Loading channels & people');
        const { channels, failed } = await loadWorkspaceLists(queryClient);
        const channel = channels?.find((c) => c.isDefault) ?? channels?.[0];
        const roomId = channel && isWide() ? channel.id : undefined;
        const route = roomId ? `/channels/${roomId}` : '/';

        step(92, 'Opening workspace');
        router.replace(route as Route);
        // The workspace layout's server snapshot holds the old workspace's lists, and would fill any list that
        // failed here. Only then is the server asked for this workspace's own.
        if (failed) router.refresh();
        await open({ route, roomId, preload: true }, id);
        // WorkspaceSplashGate mounts the new workspace under the opaque splash, which fades only once that
        // render has painted. A long commit can outlast the first wait's timeout, so the second sees the paint.
        step(100, 'Ready', true);
        await nextPaint();
        await nextPaint();
        finish(target, id);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : 'Could not switch workspace.'
        );
        if (ticket.current === id) writeSplash(SPLASH_IDLE);
      }
    })();
  };

  const openSignInEntry = async () => {
    const activeId = await fetchActiveWorkspaceId().catch(() => null);
    const active = workspaces.find(({ id }) => id === activeId);
    if (active) {
      if (entry === 'instant') settle();
      else void enter(active);
      return;
    }

    endLanding();
    const signIn = signInEntry(
      workspaces,
      userId ? readLastVisit(userId) : null
    );
    if (signIn.kind === 'open') switchWorkspace(signIn.workspace);
    else if (signIn.kind === 'choose') {
      // Next keeps this tree hidden while onboarding shows, so entry runs again once a choice brings it back.
      // The entering splash covers the dashboard until onboarding replaces it.
      entered.current = false;
      router.replace('/onboarding');
    } else finish(null, ticket.current);
  };

  const onActiveSettled = useEffectEvent(() => {
    if (activeWorkspace && entry === 'instant') settle();
    else if (activeWorkspace) void enter(activeWorkspace);
    else void openSignInEntry();
  });

  // Runs once, when Better Auth first knows the active workspace.
  useEffect(() => {
    if (isActivePending || entered.current) return;
    entered.current = true;
    onActiveSettled();
  }, [isActivePending]);

  return { switchWorkspace };
}
