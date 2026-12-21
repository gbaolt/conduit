import type {
  RoomBookmark,
  RoomBookmarkKind,
  RoomFolder,
  RoomTabLayout,
} from '@conduit/contract';

export type RoomTabsSnapshot = {
  layout: RoomTabLayout;
  roomKind: 'channel' | 'dm';
  issuePrefix: string | null;
  folders: RoomFolder[];
  bookmarks: RoomBookmark[];
  /** Ids of the room's canvases that are not deleted. */
  roomCanvasIds: string[];
};

export type NewRoomFolder = {
  organizationId: string;
  roomId: string;
  name: string;
  createdById: string;
};

export type NewRoomBookmark = {
  organizationId: string;
  roomId: string;
  folderId: string | null;
  kind: RoomBookmarkKind;
  title: string;
  emoji: string | null;
  url: string | null;
  canvasId: string | null;
  fileId: string | null;
  createdById: string;
};

export type RoomBookmarkPatch = {
  title?: string;
  emoji?: string | null;
  url?: string;
};

export abstract class RoomTabsRepository {
  abstract getState(roomId: string): Promise<RoomTabsSnapshot>;

  abstract setLayout(
    roomId: string,
    layout: RoomTabLayout
  ): Promise<RoomTabLayout>;

  abstract findFolder(folderId: string): Promise<RoomFolder | null>;

  /** Throws `NAME_TAKEN`. */
  abstract createFolder(input: NewRoomFolder): Promise<RoomFolder>;

  /** Throws `NAME_TAKEN`. */
  abstract renameFolder(folderId: string, name: string): Promise<RoomFolder>;

  /** The folder's bookmarks go with it. */
  abstract deleteFolder(folderId: string): Promise<void>;

  abstract findBookmark(bookmarkId: string): Promise<RoomBookmark | null>;

  /** A canvas that is not deleted. */
  abstract findCanvasTarget(
    canvasId: string
  ): Promise<{ id: string; roomId: string | null; title: string } | null>;

  /** A file that is not deleted. */
  abstract findFileTarget(
    fileId: string
  ): Promise<{ id: string; roomId: string; name: string } | null>;

  /** Appends the bookmark after the last one in its room and folder. */
  abstract addBookmark(input: NewRoomBookmark): Promise<RoomBookmark>;

  abstract updateBookmark(
    bookmarkId: string,
    patch: RoomBookmarkPatch
  ): Promise<RoomBookmark>;

  /** Places the bookmark at `position` in the target container and renumbers the source and target containers from 0. */
  abstract moveBookmark(
    bookmarkId: string,
    folderId: string | null,
    position: number
  ): Promise<RoomBookmark>;

  abstract removeBookmark(bookmarkId: string): Promise<void>;
}
