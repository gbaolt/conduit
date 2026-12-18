import type { RoomLibraryFilter } from '@conduit/contract';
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
  IconCloudOff,
  IconFiles,
  IconLink,
  IconPhoto,
  IconSearch,
} from '@tabler/icons-react';

import { libraryEmptyCopy } from '../../lib/room-library';
import { RoomLibraryItems } from './room-library-list';

const SKELETON_TITLE_WIDTHS = ['w-48', 'w-64', 'w-40', 'w-56', 'w-44', 'w-60'];

/** Rows shaped like the loaded ones, while the first page loads. */
export function RoomLibrarySkeleton() {
  return (
    <RoomLibraryItems>
      {SKELETON_TITLE_WIDTHS.map((width) => (
        <li key={width}>
          {/* Bordered like the row buttons inside each loaded `li`, so nothing moves when they arrive. */}
          <div className="flex items-center gap-3 border border-transparent px-4 py-2.5">
            <Skeleton className="size-9 shrink-0 rounded-md" />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <Skeleton className={`h-4 max-w-full ${width}`} />
              <Skeleton className="h-3 w-32 max-w-full" />
            </div>
          </div>
        </li>
      ))}
    </RoomLibraryItems>
  );
}

function EmptyFilterIcon({ filter }: { filter: RoomLibraryFilter }) {
  if (filter === 'media') return <IconPhoto />;
  if (filter === 'links') return <IconLink />;
  return <IconFiles />;
}

/** Nothing matched: what the filter would hold, or the search that found nothing. */
export function RoomLibraryEmpty({
  filter,
  query,
}: {
  filter: RoomLibraryFilter;
  query: string;
}) {
  const { title, description } = libraryEmptyCopy(filter, query);
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          {query ? <IconSearch /> : <EmptyFilterIcon filter={filter} />}
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

/** The first page failed. Never shown as an empty library. */
export function RoomLibraryError({ onRetry }: { onRetry: () => void }) {
  return (
    <Empty role="alert">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconCloudOff />
        </EmptyMedia>
        <EmptyTitle>Could not load files and links</EmptyTitle>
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
