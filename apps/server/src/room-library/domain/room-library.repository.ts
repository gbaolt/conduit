import type {
  Canvas,
  ListedFile,
  RoomLibraryFilter,
  RoomLibrarySort,
} from '@conduit/contract';

export type LibrarySharer = { id: string; name: string };

/** Where a page ends: the last item's `createdAt` and `sortId`. */
export type LibraryCursor = { at: Date; id: string };

/** What an item is, before the viewer's `access` on a canvas is worked out. */
export type StoredLibraryEntry =
  | { kind: 'file'; file: ListedFile }
  | {
      kind: 'canvas';
      canvas: Omit<Canvas, 'access'>;
      sharedBy: LibrarySharer;
      sharedAt: Date;
    }
  | {
      kind: 'link';
      url: string;
      title: string | null;
      domain: string;
      messageId: string;
      sharedBy: LibrarySharer;
      sharedAt: Date;
    };

/** An entry with the keys it sorts by, which the next page's cursor is made from. */
export type StoredLibraryItem = {
  entry: StoredLibraryEntry;
  /** Unique within the room's library, so `(createdAt, sortId)` orders every item. */
  sortId: string;
  createdAt: Date;
};

export type ListRoomLibraryQuery = {
  /** The room's workspace, so the page query can use the workspace indexes on files and canvases. */
  organizationId: string;
  roomId: string;
  filter: RoomLibraryFilter;
  /** Part of a file name, canvas title, link URL, or link title, ignoring case. */
  query?: string;
  sort: RoomLibrarySort;
  cursor: LibraryCursor | null;
  limit: number;
};

/** The files, canvases, and links shared in a room. */
export abstract class RoomLibraryRepository {
  /**
   * One page, `limit` items at most, and where the next page starts, or null on the last page. The caller has checked
   * access to the room.
   */
  abstract list(
    input: ListRoomLibraryQuery
  ): Promise<{ items: StoredLibraryItem[]; next: LibraryCursor | null }>;
}
