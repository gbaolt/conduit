'use client';

import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@conduit/ui/components/tabs';
import { parseAsStringLiteral, useQueryState } from 'nuqs';
import type { ReactNode } from 'react';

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
      <div className="shrink-0 border-b px-4">
        <TabsList variant="line" aria-label="Issue views">
          {workspaceIssuesViews.map((each) => (
            <TabsTrigger
              key={each.id}
              value={each.id}
              className="h-full flex-none translate-y-1 px-2 after:bottom-0!"
            >
              {each.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      <TabsContent
        value={view}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-8"
      >
        {children}
      </TabsContent>
    </Tabs>
  );
}
