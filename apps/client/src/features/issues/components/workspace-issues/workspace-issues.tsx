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
import {
  IssueListError,
  IssueListLoadMore,
  IssueListSkeleton,
} from '../issue-list-states';
import { IssueList } from '../issues-tab/issue-list';
import { WorkspaceIssuesTabsSkeleton } from './workspace-issues-skeleton';
import { WorkspaceIssuesEmpty } from './workspace-issues-states';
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

  if (query.isError && !query.data) {
    return <IssueListError onRetry={() => void query.refetch()} />;
  }
  if (!query.data) return <IssueListSkeleton />;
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
      <IssueListLoadMore query={query} />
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
