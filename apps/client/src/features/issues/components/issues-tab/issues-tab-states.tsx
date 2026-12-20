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
import {
  IconCircleDot,
  IconCloudOff,
  IconFilterOff,
  IconPlus,
  IconToggleLeft,
} from '@tabler/icons-react';

const SKELETON_TITLE_WIDTHS = ['w-48', 'w-64', 'w-40', 'w-56', 'w-44', 'w-60'];

export function IssuesTabSkeleton() {
  return (
    <div role="status" aria-label="Loading issues">
      {SKELETON_TITLE_WIDTHS.map((width) => (
        <div key={width} className="flex h-11 items-center gap-3 border-b px-6">
          <Skeleton className="size-4 shrink-0" />
          <Skeleton className="h-4 w-12 shrink-0" />
          <Skeleton className={`h-4 max-w-full ${width}`} />
        </div>
      ))}
    </div>
  );
}

/** The channel has Issues on and no issues yet. */
export function IssuesTabEmpty({
  roomName,
  onNew,
}: {
  roomName: string;
  onNew?: () => void;
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconCircleDot />
        </EmptyMedia>
        <EmptyTitle>No issues yet</EmptyTitle>
        <EmptyDescription>
          Create the first issue for #{roomName}.
        </EmptyDescription>
      </EmptyHeader>
      {onNew && (
        <EmptyContent>
          <Button onClick={onNew}>
            <IconPlus data-icon="inline-start" />
            New issue
          </Button>
        </EmptyContent>
      )}
    </Empty>
  );
}

/** The filters match no issue. The channel may still have others. */
export function IssuesTabFilteredEmpty({ onClear }: { onClear: () => void }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconFilterOff />
        </EmptyMedia>
        <EmptyTitle>No matching issues</EmptyTitle>
        <EmptyDescription>
          No issue in this channel matches these filters.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" size="sm" onClick={onClear}>
          Show all issues
        </Button>
      </EmptyContent>
    </Empty>
  );
}

/** A stale `?tab=issues` link to a channel that never turned Issues on. */
export function IssuesTabOff() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconToggleLeft />
        </EmptyMedia>
        <EmptyTitle>Issues are off in this channel</EmptyTitle>
        <EmptyDescription>
          A channel manager can turn them on from the tab menu.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

/** The first page failed. Never shown as an empty channel. */
export function IssuesTabError({ onRetry }: { onRetry: () => void }) {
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
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      </EmptyContent>
    </Empty>
  );
}
