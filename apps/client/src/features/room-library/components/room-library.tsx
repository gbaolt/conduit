'use client';

import type { RoomLibraryFilter, RoomLibrarySort } from '@conduit/contract';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';

import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { roomLibraryQuery } from '@/services/room-library/queries';

import { RoomLibraryList } from './room-library-list';
import {
  RoomLibraryEmpty,
  RoomLibraryError,
  RoomLibrarySkeleton,
} from './room-library-states';
import {
  RoomLibraryFilters,
  RoomLibrarySearch,
  RoomLibrarySortSelect,
} from './room-library-toolbar';

const SEARCH_DEBOUNCE_MS = 250;

/**
 * The "Files & links" tab of a channel or DM: its files, canvases, and links in one searchable list.
 * Filter, sort, and search are local, so leaving the tab starts over.
 */
export function RoomLibrary({
  roomId,
  onOpenCanvas,
}: {
  roomId: string;
  onOpenCanvas: (canvasId: string) => void;
}) {
  const [filter, setFilter] = useState<RoomLibraryFilter>('all');
  const [sort, setSort] = useState<RoomLibrarySort>('newest');
  const [search, setSearch] = useState('');
  const query = useDebouncedValue(search, SEARCH_DEBOUNCE_MS).trim();
  // The last filter's rows stay, dimmed, while the next filter or search loads.
  const library = useInfiniteQuery({
    ...roomLibraryQuery({ roomId, filter, query, sort }),
    placeholderData: keepPreviousData,
  });
  const items = library.data?.pages.flatMap((page) => page.items) ?? [];

  let content: ReactNode;
  if (library.isError && !library.data && !library.isFetching) {
    content = <RoomLibraryError onRetry={() => void library.refetch()} />;
  } else if (
    !library.data ||
    // The last filter's empty result says nothing about the next one.
    (library.isPlaceholderData && items.length === 0)
  ) {
    content = <RoomLibrarySkeleton />;
  } else if (items.length === 0 && !library.hasNextPage) {
    content = <RoomLibraryEmpty filter={filter} query={query} />;
  } else {
    content = (
      <RoomLibraryList
        dimmed={library.isPlaceholderData}
        items={items}
        hasNextPage={library.hasNextPage}
        isFetchingNextPage={library.isFetchingNextPage}
        isFetchNextPageError={library.isFetchNextPageError}
        onLoadMore={() => void library.fetchNextPage()}
        onOpenCanvas={onOpenCanvas}
      />
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="flex min-h-full flex-col gap-3 px-4 pb-4">
        {/* Stays in view while the list scrolls under it. */}
        <div className="bg-background sticky top-0 z-10 flex flex-col gap-3 pt-4 pb-1">
          <RoomLibrarySearch value={search} onChange={setSearch} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <RoomLibraryFilters value={filter} onChange={setFilter} />
            <RoomLibrarySortSelect value={sort} onChange={setSort} />
          </div>
        </div>
        {content}
      </div>
    </div>
  );
}
