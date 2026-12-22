'use client';

import { Button } from '@conduit/ui/components/button';
import { IconCircleDot, IconPlus } from '@tabler/icons-react';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Suspense, useState } from 'react';

import { PageHeader } from '@/components/page-header';
import {
  flattenIssues,
  workspaceIssuesQuery,
  type WorkspaceIssuesScope,
} from '@/services/issues/queries';

import { issueHref } from '../../lib/issue-href';
import { IssueComposerDialog } from '../dialogs/issue-composer-dialog';
import {
  IssueListError,
  IssueListLoadMore,
  IssueListSkeleton,
} from '../issue-list-states';
import { IssueList } from '../issues-tab/issue-list';
import {
  useWorkspaceIssueFilters,
  type WorkspaceIssueFilters,
} from './use-workspace-issue-filters';
import { WorkspaceIssuesTabsSkeleton } from './workspace-issues-skeleton';
import {
  WorkspaceIssuesEmpty,
  WorkspaceIssuesFilteredEmpty,
} from './workspace-issues-states';
import {
  useWorkspaceIssuesView,
  WorkspaceIssuesTabs,
} from './workspace-issues-tabs';
import { WorkspaceIssuesToolbar } from './workspace-issues-toolbar';

/** The open view's issues across every channel, grouped by status. A row opens the issue in its channel. */
function WorkspaceIssuesResults({
  view,
  filters,
}: {
  view: WorkspaceIssuesScope;
  filters: WorkspaceIssueFilters;
}) {
  const router = useRouter();
  // The last results stay while a new search or filter loads, so typing never flashes the skeleton.
  const query = useInfiniteQuery({
    ...workspaceIssuesQuery(view, filters.listFilters),
    placeholderData: keepPreviousData,
  });
  const issues = flattenIssues(query.data);

  if (query.isError && !query.data) {
    return (
      <IssueListError
        retrying={query.isFetching}
        onRetry={() => void query.refetch()}
      />
    );
  }
  if (!query.data) return <IssueListSkeleton />;
  if (issues.length === 0 && !query.hasNextPage) {
    return filters.active || filters.hasQuery ? (
      <WorkspaceIssuesFilteredEmpty onClear={filters.clearAll} />
    ) : (
      <WorkspaceIssuesEmpty view={view} />
    );
  }
  return (
    <>
      <IssueList
        issues={issues}
        selectedKey={null}
        onOpen={(key) => {
          const issue = issues.find((each) => each.key === key);
          if (issue) router.push(issueHref(issue));
        }}
      />
      <IssueListLoadMore query={query} />
    </>
  );
}

/** The toolbar stays put while the view's issues scroll under it. */
function WorkspaceIssuesContent() {
  const [view] = useWorkspaceIssuesView();
  const filters = useWorkspaceIssueFilters();

  return (
    <>
      <WorkspaceIssuesToolbar view={view} filters={filters} />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-8">
        {/* Keyed by view, so another tab never shows this one's issues while it loads. */}
        <WorkspaceIssuesResults key={view} view={view} filters={filters} />
      </div>
    </>
  );
}

/** The Issues page: the issues assigned to the viewer, created by them, or unassigned, from every channel. */
export function WorkspaceIssues() {
  const [composing, setComposing] = useState(false);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader icon={IconCircleDot} title="Issues">
        <Button size="sm" onClick={() => setComposing(true)}>
          <IconPlus data-icon="inline-start" />
          New issue
        </Button>
      </PageHeader>
      <Suspense
        fallback={
          <>
            <WorkspaceIssuesTabsSkeleton />
            <IssueListSkeleton />
          </>
        }
      >
        <WorkspaceIssuesTabs>
          <WorkspaceIssuesContent />
        </WorkspaceIssuesTabs>
      </Suspense>
      <IssueComposerDialog open={composing} onOpenChange={setComposing} />
    </div>
  );
}
