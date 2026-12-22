import type { IssueStatus, ListIssuesInput } from '@conduit/contract';
import { useInfiniteQuery } from '@tanstack/react-query';

import { flattenIssues, roomIssuesQuery } from '@/services/issues/queries';

import type { IssueView } from '../../hooks/use-issue-filters';
import {
  IssueListError,
  IssueListLoadMore,
  IssueListSkeleton,
} from '../issue-list-states';
import { IssueBoard } from './issue-board';
import { IssueList } from './issue-list';
import { IssuesTabEmpty, IssuesTabFilteredEmpty } from './issues-tab-states';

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
  onNew?: (status?: IssueStatus) => void;
  canEdit: boolean;
}) {
  const query = useInfiniteQuery(roomIssuesQuery(roomId, filters));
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
  if (view === 'list' && issues.length === 0 && !query.hasNextPage) {
    return filters ? (
      <IssuesTabFilteredEmpty onClear={onClearFilters} />
    ) : (
      <IssuesTabEmpty roomName={roomName} onNew={onNew && (() => onNew())} />
    );
  }
  return (
    <>
      {view === 'board' ? (
        <IssueBoard
          issues={issues}
          selectedKey={selectedKey}
          onOpen={onOpen}
          onNew={onNew}
          canEdit={canEdit}
        />
      ) : (
        <IssueList
          issues={issues}
          selectedKey={selectedKey}
          onOpen={onOpen}
          canEdit={canEdit}
          reorderable={canEdit}
        />
      )}
      <IssueListLoadMore query={query} />
    </>
  );
}
