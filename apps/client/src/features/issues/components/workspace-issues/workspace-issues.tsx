'use client';

import { Button } from '@conduit/ui/components/button';
import { IconCircleDot, IconPlus } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Suspense, useState } from 'react';

import { PageHeader } from '@/components/page-header';
import { flattenIssues, workspaceIssuesQuery } from '@/services/issues/queries';

import { issueHref } from '../../lib/issue-href';
import { IssueComposerDialog } from '../dialogs/issue-composer-dialog';
import { IssueList } from '../issues-tab/issue-list';
import {
  WorkspaceIssuesSkeleton,
  WorkspaceIssuesTabsSkeleton,
} from './workspace-issues-skeleton';
import {
  WorkspaceIssuesEmpty,
  WorkspaceIssuesError,
} from './workspace-issues-states';
import {
  useWorkspaceIssuesView,
  WorkspaceIssuesTabs,
} from './workspace-issues-tabs';

/** The open view's issues across every channel, grouped by status. A row opens the issue in its channel. */
function WorkspaceIssuesContent() {
  const router = useRouter();
  const [view] = useWorkspaceIssuesView();
  const query = useInfiniteQuery(workspaceIssuesQuery(view));
  const issues = flattenIssues(query.data);

  if (query.isError && !query.isFetchNextPageError) {
    return <WorkspaceIssuesError onRetry={() => void query.refetch()} />;
  }
  if (!query.data) return <WorkspaceIssuesSkeleton />;
  if (issues.length === 0 && !query.hasNextPage) {
    return <WorkspaceIssuesEmpty view={view} />;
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
      {query.hasNextPage && (
        <div className="flex justify-center p-4">
          <Button
            variant="outline"
            size="sm"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            Load more
          </Button>
        </div>
      )}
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
            <WorkspaceIssuesSkeleton />
          </>
        }
      >
        <WorkspaceIssuesTabs />
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-8">
          <WorkspaceIssuesContent />
        </div>
      </Suspense>
      <IssueComposerDialog open={composing} onOpenChange={setComposing} />
    </div>
  );
}
