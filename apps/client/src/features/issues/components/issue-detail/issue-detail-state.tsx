import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@conduit/ui/components/empty';
import { Skeleton } from '@conduit/ui/components/skeleton';
import { ORPCError } from '@orpc/client';
import { IconCloudOff, IconFileOff } from '@tabler/icons-react';
import type { UseQueryResult } from '@tanstack/react-query';

import { StatusButton } from '@/components/async/status-button';

import { IssueDetailHeader } from './issue-detail-header';

/** Loading, failed, or unreadable. The header stays so the panel can always close. */
export function IssueDetailState({
  query,
  issueKey,
  onClose,
}: {
  query: Pick<
    UseQueryResult,
    'isError' | 'isSuccess' | 'isFetching' | 'error' | 'refetch'
  >;
  issueKey: string;
  onClose: () => void;
}) {
  const failed = query.isError || query.isSuccess;
  const missing =
    query.isSuccess ||
    (query.error instanceof ORPCError &&
      ['NOT_FOUND', 'FORBIDDEN', 'UNAUTHORIZED'].includes(query.error.code));

  return (
    <>
      <IssueDetailHeader issueKey={issueKey} onClose={onClose} />
      {!failed && (
        <div
          role="status"
          aria-label="Loading issue"
          className="flex flex-col gap-3 p-4"
        >
          <Skeleton className="h-7 w-64 max-w-full" />
          <Skeleton className="h-7 w-72 max-w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      )}
      {failed && (
        <Empty role={missing ? undefined : 'alert'}>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              {missing ? <IconFileOff /> : <IconCloudOff />}
            </EmptyMedia>
            <EmptyTitle>
              {missing
                ? "This issue isn't available"
                : 'Could not load this issue'}
            </EmptyTitle>
            <EmptyDescription>
              {missing
                ? 'It was deleted, or you cannot read it.'
                : 'Check your connection and try again.'}
            </EmptyDescription>
          </EmptyHeader>
          {!missing && (
            <EmptyContent>
              <StatusButton
                variant="outline"
                size="sm"
                status={query.isFetching ? 'loading' : 'idle'}
                onClick={() => void query.refetch()}
              >
                Try again
              </StatusButton>
            </EmptyContent>
          )}
        </Empty>
      )}
    </>
  );
}
