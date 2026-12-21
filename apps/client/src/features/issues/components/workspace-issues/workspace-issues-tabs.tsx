'use client';

import { Tabs, TabsContent, TabsTrigger } from '@conduit/ui/components/tabs';
import { parseAsStringLiteral, useQueryState } from 'nuqs';
import type { ReactNode } from 'react';

import { RoomTabsBar } from '@/features/rooms/components/room-tabs/room-tabs-bar';
import type { WorkspaceIssuesScope } from '@/services/issues/queries';

export const workspaceIssuesViews = [
  { id: 'assigned', label: 'My issues' },
  { id: 'created', label: 'Created by me' },
  { id: 'unassigned', label: 'Unassigned' },
] as const satisfies readonly { id: WorkspaceIssuesScope; label: string }[];

const viewParser = parseAsStringLiteral(
  workspaceIssuesViews.map((view) => view.id)
).withDefault('assigned');

/** The open view, kept in `?view=` so a link opens the same tab. */
export function useWorkspaceIssuesView() {
  return useQueryState('view', viewParser);
}

/** A tab per view, with the active view's list inside its tab panel. */
export function WorkspaceIssuesTabs({ children }: { children: ReactNode }) {
  const [view, setView] = useWorkspaceIssuesView();

  return (
    <Tabs
      value={view}
      onValueChange={(next) => {
        const match = workspaceIssuesViews.find((each) => each.id === next);
        if (match) void setView(match.id);
      }}
      className="flex min-h-0 flex-1 flex-col gap-0"
    >
      <RoomTabsBar label="Issue views">
        {workspaceIssuesViews.map((each) => (
          <TabsTrigger
            key={each.id}
            value={each.id}
            className="h-8 shrink-0 px-2 after:bottom-0! focus-visible:ring-inset"
          >
            {each.label}
          </TabsTrigger>
        ))}
      </RoomTabsBar>
      <TabsContent value={view} className="flex min-h-0 flex-1 flex-col">
        {children}
      </TabsContent>
    </Tabs>
  );
}
