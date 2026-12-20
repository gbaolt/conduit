import type { ListIssuesInput } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import { useInfiniteQuery } from '@tanstack/react-query';

import { flattenIssues, roomIssuesQuery } from '@/services/issues/queries';

import { IssueBoard } from './issue-board';
import { IssueList } from './issue-list';
import {
  IssuesTabEmpty,
  IssuesTabError,
  IssuesTabFilteredEmpty,
  IssuesTabSkeleton,
} from './issues-tab-states';
import type { IssueView } from './use-issue-filters';

/**
 * The issues area: loading, failed, empty, or the issues as a list or a board with a way to load more.
 * Both views read the same filtered pages. The board keeps its five columns even when nothing matches.
 */
export function IssuesTabContent({
  roomId,
  roomName,
  view,
  filters,
  onClearFilters,
  selectedKey,
  onOpen,
  onNew,
  canEdit,
}: {
  roomId: string;
  roomName: string;
  view: IssueView;
  filters: ListIssuesInput['filters'];
  onClearFilters: () => void;
  selectedKey: string | null;
  onOpen: (key: string) => void;
  onNew?: () => void;
  canEdit: boolean;
}) {
  const query = useInfiniteQuery(roomIssuesQuery(roomId, filters));
  const issues = flattenIssues(query.data);

  if (query.isError && !query.isFetchNextPageError) {
    return <IssuesTabError onRetry={() => void query.refetch()} />;
  }
  if (!query.data) return <IssuesTabSkeleton />;
  if (view === 'list' && issues.length === 0 && !query.hasNextPage) {
    return filters ? (
      <IssuesTabFilteredEmpty onClear={onClearFilters} />
    ) : (
      <IssuesTabEmpty roomName={roomName} onNew={onNew} />
    );
  }
  return (
    <>
      {view === 'board' ? (
        <IssueBoard
          issues={issues}
          selectedKey={selectedKey}
          onOpen={onOpen}
          canEdit={canEdit}
        />
      ) : (
        <IssueList
          issues={issues}
          selectedKey={selectedKey}
          onOpen={onOpen}
          canEdit={canEdit}
        />
      )}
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
