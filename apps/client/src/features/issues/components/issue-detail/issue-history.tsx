import type { Issue } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@conduit/ui/components/empty';
import { Skeleton } from '@conduit/ui/components/skeleton';
import { IconCloudOff } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';

import { issueHistoryQuery } from '@/services/issues/queries';

import { isShownEvent, IssueHistoryItem } from './issue-history-item';

/** The issue's changes, newest first. */
export function IssueHistory({ issue }: { issue: Issue }) {
  const query = useInfiniteQuery(issueHistoryQuery(issue.id));

  if (query.isError && !query.isFetchNextPageError) {
    return (
      <Empty role="alert">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <IconCloudOff />
          </EmptyMedia>
          <EmptyTitle>Could not load history</EmptyTitle>
          <EmptyDescription>
            Check your connection and try again.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void query.refetch()}
          >
            Try again
          </Button>
        </EmptyContent>
      </Empty>
    );
  }
  if (!query.data) {
    return (
      <div
        role="status"
        aria-label="Loading history"
        className="flex flex-col gap-3 p-4"
      >
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-4 w-56" />
      </div>
    );
  }
  const events = query.data.pages
    .flatMap((page) => page.events)
    .filter(isShownEvent);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <ul>
        {events.map((event) => (
          <IssueHistoryItem
            key={event.revision}
            roomId={issue.roomId}
            event={event}
            sourceMessageId={issue.sourceMessageId}
          />
        ))}
      </ul>
      {query.hasNextPage && (
        <div className="flex justify-center p-4">
          <Button
            variant="outline"
            size="sm"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            Load more history
          </Button>
        </div>
      )}
    </div>
  );
}
