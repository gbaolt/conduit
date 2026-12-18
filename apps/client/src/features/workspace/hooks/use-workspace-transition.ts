'use client';

import type { Organization } from '@conduit/contract';
import { toast } from '@conduit/ui/components/toast';
import { useQueryClient } from '@tanstack/react-query';
import type { Route } from 'next';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import {
  readLandingRestore,
  resolveLandingRestore,
} from '@/lib/landing-restore';
import { readLastVisit, restorePath } from '@/lib/last-visit';
import {
  clearWorkspaceCache,
  fetchActiveWorkspaceId,
  useSwitchWorkspace,
} from '@/services/workspaces/hooks';
import { workspacesQuery } from '@/services/workspaces/queries';

import { signInEntry } from '../lib/sign-in-entry';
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
  withTimeout,
  type WorkspaceTransition,
} from '../lib/workspace-transition';

const ENTERING: WorkspaceTransition = {
  phase: 'entering',
  progress: 45,
  status: 'Preparing workspace',
};
const SESSION_TIMEOUT_MS = 10_000;

/** The signed-in session the dashboard enters for. `null` while it loads. */
export type EntrySession = { id: string; userId: string } | 'unknown' | null;

/**
 * Drives the workspace splash. On a first open or a hard reload it covers the dashboard until the sidebar's
 * lists and the room it opens onto have loaded; a cached reload or an in-app return opens straight onto the
 * page (see `readWorkspaceEntry`). It covers every switch while the old workspace's cache is dropped and the
 * new one's lists and default channel are fetched. A viewer with no active workspace, as right after sign-in,
 * gets their only workspace or the one they last used in this browser, as a switch, or else chooses on onboarding.
 * Entry runs once per session: Next keeps the dashboard mounted but hidden across a sign-out and a sign-in.
 */
export function useWorkspaceTransition({
  activeWorkspace,
  isActivePending,
  workspaces,
  session,
}: {
  activeWorkspace: Organization | null;
  isActivePending: boolean;
  workspaces: Organization[];
  session: EntrySession;
}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const { mutateAsync: setActive } = useSwitchWorkspace();
  const [entry] = useState(readWorkspaceEntry);
  // Each flow takes a ticket, so a stale flow's steps never move the splash of a newer one.
  const ticket = useRef(0);
  // The session entry last ran for.
  const entered = useRef<string | null>(null);
  const pathnameRef = useRef(pathname);
  const activeId = activeWorkspace?.id;

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  const userId = typeof session === 'object' ? session?.userId : undefined;

  /** Reads the visit `/` restores while it is pending, before any page of this load is recorded over it. */
  const resolveRestore = (
    workspace: Organization,
    rooms: Parameters<typeof restorePath>[2]
  ) => {
    if (readLandingRestore() !== 'pending') return null;
    const path = userId
      ? restorePath(readLastVisit(userId), workspace.id, rooms)
      : null;
    resolveLandingRestore(path);
    return path;
  };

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
      const restore = resolveRestore(workspace, { channels, dms });
      const opening = enteringOpening(restore ?? pathnameRef.current, channels);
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

  // A cached reload opens straight onto the page, which waits only for its restore.
  const enterInstantly = async (workspace: Organization) => {
    settle();
    if (readLandingRestore() !== 'pending') return;
    const { channels, dms } = await loadWorkspaceLists(queryClient);
    resolveRestore(workspace, { channels, dms });
  };

  /**
   * The workspace the server holds active. Better Auth's atom keeps its last value across a remount, so its null
   * can be stale, as after choosing on onboarding. A workspace just created or joined may be newer than `workspaces`.
   */
  const fetchActiveWorkspace = async () => {
    const activeId = await withTimeout(
      fetchActiveWorkspaceId().catch(() => null),
      SESSION_TIMEOUT_MS
    );
    if (!activeId) return null;
    const find = (list: Organization[]) =>
      list.find(({ id }) => id === activeId) ?? null;
    return (
      find(workspaces) ??
      find(
        await queryClient
          .fetchQuery({ ...workspacesQuery, staleTime: 0 })
          .catch(() => [])
      )
    );
  };

  const runEntry = async () => {
    // Without an active workspace, the splash covers the dashboard until a workspace or onboarding opens.
    if (!activeWorkspace && readSplash().phase === 'idle')
      writeSplash(ENTERING);
    const active = activeWorkspace ?? (await fetchActiveWorkspace());
    if (active) {
      if (entry === 'instant') void enterInstantly(active);
      else void enter(active);
      return;
    }

    resolveLandingRestore(null);
    const signIn = signInEntry(
      workspaces,
      userId ? readLastVisit(userId) : null
    );
    if (signIn.kind === 'open') switchWorkspace(signIn.workspace);
    else if (signIn.kind === 'choose') {
      // Onboarding picks the workspace. Entry runs again when its choice shows this dashboard once more.
      entered.current = null;
      router.replace('/onboarding');
    } else finish(null, ticket.current);
  };

  const onSessionSettled = useEffectEvent(() => {
    void runEntry();
  });

  const sessionId = typeof session === 'object' ? session?.id : session;

  // Runs once per session, when Better Auth first knows the active workspace.
  useEffect(() => {
    if (isActivePending || !sessionId || entered.current === sessionId) return;
    entered.current = sessionId;
    onSessionSettled();
  }, [isActivePending, sessionId]);

  return { switchWorkspace };
}
