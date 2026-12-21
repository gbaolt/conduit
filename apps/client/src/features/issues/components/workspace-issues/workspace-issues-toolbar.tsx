'use client';

import type { WorkspaceMember } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import { Input } from '@conduit/ui/components/input';
import { Kbd } from '@conduit/ui/components/kbd';
import { IconSearch, IconX } from '@tabler/icons-react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import {
  flattenIssues,
  workspaceIssuesQuery,
  type WorkspaceIssuesScope,
} from '@/services/issues/queries';
import { membersQuery } from '@/services/workspaces/queries';

import {
  IssueFilterChips,
  type IssueFilterLabel,
  IssueFilterMenu,
} from '../issue-filters';
import type { WorkspaceIssueFilters } from './use-workspace-issue-filters';

const activeMembers = (members: WorkspaceMember[]) =>
  members.filter((member) => member.status === 'active');

/** The view's labels with ids, from the unfiltered list so a filter never hides the other choices. */
function useViewLabels(view: WorkspaceIssuesScope) {
  const { data } = useInfiniteQuery(workspaceIssuesQuery(view));
  const labels = new Map<string, IssueFilterLabel>();
  for (const issue of flattenIssues(data))
    for (const label of issue.labels)
      if (!labels.has(label.id)) labels.set(label.id, label);
  return [...labels.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const shortcuts = [
  { keys: ['J', 'K'], label: 'Move' },
  { keys: ['S'], label: 'Status' },
  { keys: ['P'], label: 'Priority' },
  { keys: ['A'], label: 'Assignee' },
  { keys: ['L'], label: 'Labels' },
] as const;

function WorkspaceIssuesShortcuts() {
  return (
    <div className="text-muted-foreground ml-auto hidden items-center gap-3 text-xs lg:flex">
      {shortcuts.map((shortcut) => (
        <span key={shortcut.label} className="flex items-center gap-1">
          {shortcut.keys.map((key) => (
            <Kbd key={key}>{key}</Kbd>
          ))}
          {shortcut.label}
        </span>
      ))}
    </div>
  );
}

/** An icon next to Filter that opens a search field. Escape or Clear empties it and folds it back to the icon. */
function WorkspaceIssuesSearch({
  query,
  onQueryChange,
}: {
  query: string;
  onQueryChange: (query: string) => void;
}) {
  const [opened, setOpened] = useState(false);
  const refocus = useRef(false);

  const close = () => {
    onQueryChange('');
    setOpened(false);
    refocus.current = true;
  };

  if (!opened && !query) {
    return (
      <Button
        ref={(node) => {
          if (node && refocus.current) {
            refocus.current = false;
            node.focus();
          }
        }}
        variant="ghost"
        size="icon-sm"
        aria-label="Search issues"
        onClick={() => setOpened(true)}
      >
        <IconSearch />
      </Button>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <Input
        type="search"
        aria-label="Search issues"
        placeholder="Search issues..."
        autoFocus={opened}
        maxLength={200}
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        onBlur={() => {
          if (!query) setOpened(false);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            close();
          }
        }}
        className="h-8 w-48 sm:w-64 [&::-webkit-search-cancel-button]:hidden"
      />
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Clear search"
        onClick={close}
      >
        <IconX />
      </Button>
    </div>
  );
}

/** The bar under the view tabs: Filter and search on the left, the list's keyboard shortcuts on the right, the active filter chips below. */
export function WorkspaceIssuesToolbar({
  view,
  filters,
}: {
  view: WorkspaceIssuesScope;
  filters: WorkspaceIssueFilters;
}) {
  const { data: members } = useQuery({
    ...membersQuery,
    select: activeMembers,
  });
  const labels = useViewLabels(view);

  return (
    <>
      <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-b px-4 py-1.5 sm:px-6">
        <IssueFilterMenu
          members={members ?? []}
          labels={labels}
          filters={filters}
        />
        <WorkspaceIssuesSearch
          query={filters.query}
          onQueryChange={filters.setQuery}
        />
        <WorkspaceIssuesShortcuts />
      </div>
      <IssueFilterChips members={members} labels={labels} filters={filters} />
    </>
  );
}
