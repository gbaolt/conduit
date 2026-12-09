import type { LibraryItem, ListedFile } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import { Spinner } from '@conduit/ui/components/spinner';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';

import { FileViewer } from '@/components/file-viewer';
import { fileUrlsQuery } from '@/services/files/queries';

import { useLoadMore } from '../hooks/use-load-more';
import { roomLibraryItemKey, RoomLibraryRow } from './room-library-row';

/** The one bordered list that rows, and their loading skeletons, sit in. */
export function RoomLibraryItems({ children }: { children: ReactNode }) {
  return (
    <ul className="divide-y overflow-hidden rounded-lg border">{children}</ul>
  );
}

/** The loaded items, then a sentinel that loads the next page as it nears the viewport. */
export function RoomLibraryList({
  items,
  hasNextPage,
  isFetchingNextPage,
  isFetchNextPageError,
  onLoadMore,
  onOpenCanvas,
}: {
  items: LibraryItem[];
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  onLoadMore: () => void;
  onOpenCanvas: (canvasId: string) => void;
}) {
  const [viewing, setViewing] = useState<ListedFile | null>(null);
  const { data: urls } = useQuery({
    ...fileUrlsQuery(viewing ? [viewing.id] : []),
    enabled: viewing !== null,
  });
  const sentinel = useLoadMore(
    onLoadMore,
    hasNextPage && !isFetchingNextPage && !isFetchNextPageError,
    items.length
  );

  return (
    <>
      <RoomLibraryItems>
        {items.map((item) => (
          <li key={roomLibraryItemKey(item)}>
            <RoomLibraryRow
              item={item}
              onOpenFile={setViewing}
              onOpenCanvas={onOpenCanvas}
            />
          </li>
        ))}
      </RoomLibraryItems>
      <div
        ref={sentinel}
        className="flex h-8 shrink-0 items-center justify-center"
      >
        {isFetchingNextPage && <Spinner />}
        {isFetchNextPageError && (
          <Button variant="ghost" size="sm" onClick={onLoadMore}>
            Could not load more. Try again
          </Button>
        )}
      </div>
      <FileViewer
        file={viewing}
        url={viewing ? urls?.get(viewing.id) : undefined}
        onClose={() => setViewing(null)}
      />
    </>
  );
}
