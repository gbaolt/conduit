'use client';

import type { Organization } from '@conduit/contract';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createContext, type ReactNode, use, useMemo } from 'react';

import { useActiveWorkspace } from '@/services/workspaces/hooks';
import { workspacesQuery } from '@/services/workspaces/queries';

import { useWorkspaceTransition } from '../hooks/use-workspace-transition';

type WorkspaceContextValue = {
  workspaces: Organization[];
  activeWorkspace: Organization | null;
  isPending: boolean;
  switchWorkspace: (workspace: Organization) => void;
};

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { data: workspaces } = useSuspenseQuery(workspacesQuery);
  const { data: activeOrganization, isPending } = useActiveWorkspace();
  const activeWorkspace = activeOrganization ?? null;
  const { switchWorkspace } = useWorkspaceTransition({
    activeWorkspace,
    isActivePending: isPending,
    firstWorkspace: workspaces[0],
  });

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
