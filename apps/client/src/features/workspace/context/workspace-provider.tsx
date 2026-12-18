'use client';

import type { Organization } from '@conduit/contract';
import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { redirect } from 'next/navigation';
import { createContext, type ReactNode, use, useMemo } from 'react';

import { sessionQuery } from '@/services/auth/queries';
import { useActiveWorkspace } from '@/services/workspaces/hooks';
import { workspacesQuery } from '@/services/workspaces/queries';

import { useRecordLastVisit } from '../hooks/use-record-last-visit';
import {
  type EntrySession,
  useWorkspaceTransition,
} from '../hooks/use-workspace-transition';

type WorkspaceContextValue = {
  workspaces: Organization[];
  activeWorkspace: Organization | null;
  isPending: boolean;
  switchWorkspace: (workspace: Organization) => void;
};

function useEntrySession(): EntrySession {
  const { data, isError } = useQuery(sessionQuery);
  if (data) return { id: data.session.id, userId: data.user.id };
  return isError ? 'unknown' : null;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { data: workspaces, isFetching } = useSuspenseQuery(workspacesQuery);
  // requireWorkspaces redirects only when the server fetch succeeds. A cached empty list that is still
  // refetching, as right after creating or joining a workspace, may be out of date.
  if (workspaces.length === 0 && !isFetching) redirect('/onboarding');

  const { data: activeOrganization, isPending } = useActiveWorkspace();
  const activeWorkspace = activeOrganization ?? null;
  const session = useEntrySession();
  const { switchWorkspace } = useWorkspaceTransition({
    activeWorkspace,
    isActivePending: isPending,
    workspaces,
    session,
  });
  useRecordLastVisit(
    typeof session === 'object' ? session?.userId : undefined,
    activeWorkspace?.id
  );

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      workspaces,
      activeWorkspace,
      isPending,
      switchWorkspace,
    }),
    [activeWorkspace, isPending, switchWorkspace, workspaces]
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const context = use(WorkspaceContext);

  if (!context) {
    throw new Error('useWorkspace must be used within WorkspaceProvider');
  }

  return context;
}
