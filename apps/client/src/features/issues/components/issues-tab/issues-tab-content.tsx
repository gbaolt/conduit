import { Button } from '@conduit/ui/components/button';
import { useInfiniteQuery } from '@tanstack/react-query';

import { flattenIssues, roomIssuesQuery } from '@/services/issues/queries';

import { IssueList } from './issue-list';
import {
  IssuesTabEmpty,
  IssuesTabError,
  IssuesTabSkeleton,
} from './issues-tab-states';

/** The list area: loading, failed, empty, or the grouped issues with a way to load more. */
export function IssuesTabContent({
  roomId,
  roomName,
  selectedKey,
  onOpen,
  onNew,
}: {
  roomId: string;
  roomName: string;
  selectedKey: string | null;
  onOpen: (key: string) => void;
  onNew?: () => void;
}) {
  const query = useInfiniteQuery(roomIssuesQuery(roomId));
  const issues = flattenIssues(query.data);

  if (query.isError && !query.isFetchNextPageError) {
    return <IssuesTabError onRetry={() => void query.refetch()} />;
  }
  if (!query.data) return <IssuesTabSkeleton />;
  if (issues.length === 0 && !query.hasNextPage) {
    return <IssuesTabEmpty roomName={roomName} onNew={onNew} />;
  }
  return (
    <>
      <IssueList issues={issues} selectedKey={selectedKey} onOpen={onOpen} />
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
