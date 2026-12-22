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

import { StatusButton } from '@/components/async/status-button';

const SKELETON_TITLE_WIDTHS = ['w-48', 'w-64', 'w-40', 'w-56', 'w-44', 'w-60'];

/** The issue rows while the first page loads, sized like `IssueListRow`. */
export function IssueListSkeleton() {
  return (
    <div role="status" aria-label="Loading issues">
      {SKELETON_TITLE_WIDTHS.map((width) => (
        <div
          key={width}
          className="flex h-11 items-center gap-3 border-b px-4 sm:px-6"
        >
          <Skeleton className="size-4 shrink-0" />
          <Skeleton className="h-4 w-12 shrink-0" />
          <Skeleton className={`h-4 max-w-full ${width}`} />
        </div>
      ))}
    </div>
  );
}

/** The first page failed. Never shown as an empty list. */
export function IssueListError({
  onRetry,
  retrying = false,
}: {
  onRetry: () => void;
  retrying?: boolean;
}) {
  return (
    <Empty role="alert">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconCloudOff />
        </EmptyMedia>
        <EmptyTitle>Could not load issues</EmptyTitle>
        <EmptyDescription>
          Check your connection and try again.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <StatusButton
          variant="outline"
          size="sm"
          status={retrying ? 'loading' : 'idle'}
          onClick={onRetry}
        >
          Try again
        </StatusButton>
      </EmptyContent>
    </Empty>
  );
}

/** The button that loads the next page of issues when more exist. */
export function IssueListLoadMore({
  query,
}: {
  query: {
    hasNextPage: boolean;
    isFetchingNextPage: boolean;
    fetchNextPage: () => Promise<unknown>;
  };
}) {
  if (!query.hasNextPage) return null;

  return (
    <div className="flex justify-center p-4">
      <StatusButton
        variant="outline"
        size="sm"
        status={query.isFetchingNextPage ? 'loading' : 'idle'}
        onClick={() => void query.fetchNextPage()}
      >
        Load more
      </StatusButton>
    </div>
  );
}
