'use client';

import type { RoomLibraryFilter, RoomLibrarySort } from '@conduit/contract';
import { useInfiniteQuery } from '@tanstack/react-query';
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
  const library = useInfiniteQuery(
    roomLibraryQuery({ roomId, filter, query, sort })
  );
  const items = library.data?.pages.flatMap((page) => page.items) ?? [];

  let content: ReactNode;
  if (library.isError && !library.data && !library.isFetching) {
    content = <RoomLibraryError onRetry={() => void library.refetch()} />;
  } else if (!library.data) {
    content = <RoomLibrarySkeleton />;
  } else if (items.length === 0) {
    content = <RoomLibraryEmpty filter={filter} query={query} />;
  } else {
    content = (
      <RoomLibraryList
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
      <div className="flex min-h-full flex-col gap-3 p-4">
        <RoomLibrarySearch value={search} onChange={setSearch} />
        <div className="flex items-center justify-between gap-2">
          <RoomLibraryFilters value={filter} onChange={setFilter} />
          <RoomLibrarySortSelect value={sort} onChange={setSort} />
        </div>
        {content}
      </div>
    </div>
  );
}
