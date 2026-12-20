'use client';

import { Tabs, TabsList, TabsTrigger } from '@conduit/ui/components/tabs';
import { parseAsStringLiteral, useQueryState } from 'nuqs';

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

/** A tab per view, under the page header with only the line beneath them. */
export function WorkspaceIssuesTabs() {
  const [view, setView] = useWorkspaceIssuesView();

  return (
    <div className="shrink-0 border-b">
      <Tabs
        value={view}
        onValueChange={(next) => {
          const match = workspaceIssuesViews.find((each) => each.id === next);
          if (match) void setView(match.id);
        }}
        className="w-full px-4"
      >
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
      </Tabs>
    </div>
  );
}
