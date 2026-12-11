import {
  type AddRoomBookmarkInput,
  type ChannelAction,
  checkChannel,
  type CreateRoomFolderInput,
  MAX_ROOM_BOOKMARKS,
  MAX_ROOM_TABS,
  type MoveRoomBookmarkInput,
  type RenameRoomFolderInput,
  resolveRoomTabs,
  type RoomTabLayout,
  type RoomTabsState,
  type SetRoomTabLayoutInput,
  type UpdateRoomBookmarkInput,
} from '@conduit/contract';
import { Inject, Injectable } from '@nestjs/common';

import {
  type RoomBookmarkPatch,
  RoomTabsRepository,
  type RoomTabsSnapshot,
} from '@/room-tabs/domain/room-tabs.repository';
import { roomTabError } from '@/room-tabs/domain/room-tabs-errors';
import {
  RoomsService,
  type RoomViewer,
} from '@/rooms/application/rooms.service';

type TabAction = Extract<ChannelAction, 'editTabs' | 'editFolders'>;

/** Folders and top-level links are tabs, and so are canvases not filed into a folder. */
function resolveTabs(layout: RoomTabLayout, state: RoomTabsSnapshot) {
  const filedCanvasIds = new Set(
    state.bookmarks
      .filter((bookmark) => bookmark.folderId !== null && bookmark.canvasId)
      .map((bookmark) => bookmark.canvasId)
  );
  return resolveRoomTabs({
    layout,
    canvasIds: state.roomCanvasIds.filter((id) => !filedCanvasIds.has(id)),
    folderIds: state.folders.map((folder) => folder.id),
    topLevelLinkIds: state.bookmarks
      .filter((bookmark) => bookmark.folderId === null)
      .map((bookmark) => bookmark.id),
  });
}

function normalizeLayout(
  layout: RoomTabLayout,
  state: RoomTabsSnapshot
): RoomTabLayout {
  const tabs = resolveTabs(layout, state);
  return {
    order: tabs.map((tab) => tab.key),
    hidden: tabs.filter((tab) => tab.hidden).map((tab) => tab.key),
  };
}

const currentTabCount = (state: RoomTabsSnapshot) =>
  resolveTabs(state.layout, state).length;

const currentItemCount = (state: RoomTabsSnapshot) =>
  state.folders.length + state.bookmarks.length;

function parseHttpUrl(raw: string) {
  try {
    const url = new URL(raw.trim());
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      return url;
    }
  } catch {
    // Falls through to the same refusal as a non-http scheme.
  }
  throw roomTabError('INVALID_TARGET', 'Enter an http or https URL.');
}

/** Tabs and the folders and bookmarks behind them. Who may edit is decided by `checkChannel`, never here. */
@Injectable()
export class RoomTabsService {
  constructor(
    @Inject(RoomTabsRepository) private readonly tabs: RoomTabsRepository,
    @Inject(RoomsService) private readonly rooms: RoomsService
  ) {}

  async get(viewer: RoomViewer, roomId: string): Promise<RoomTabsState> {
    await this.rooms.find(viewer, roomId);
    const state = await this.tabs.getState(roomId);
    return {
      layout: normalizeLayout(state.layout, state),
      folders: state.folders,
      bookmarks: state.bookmarks,
    };
  }

  async setLayout(viewer: RoomViewer, input: SetRoomTabLayoutInput) {
    await this.authorize(viewer, input.roomId, 'editTabs');
    const state = await this.tabs.getState(input.roomId);
    const layout = normalizeLayout(
      { order: input.order, hidden: input.hidden },
      state
    );
    if (layout.order.length > MAX_ROOM_TABS) {
      throw roomTabError('TAB_LIMIT_REACHED');
    }
    return this.tabs.setLayout(input.roomId, layout);
  }

  async createFolder(viewer: RoomViewer, input: CreateRoomFolderInput) {
    await this.authorize(viewer, input.roomId, 'editTabs');
    const state = await this.tabs.getState(input.roomId);
    if (currentTabCount(state) >= MAX_ROOM_TABS) {
      throw roomTabError('TAB_LIMIT_REACHED');
    }
    if (currentItemCount(state) >= MAX_ROOM_BOOKMARKS) {
      throw roomTabError('BOOKMARK_LIMIT_REACHED');
    }
    return this.tabs.createFolder({
      organizationId: viewer.organizationId,
      roomId: input.roomId,
      name: input.name.trim(),
      createdById: viewer.userId,
    });
  }

  async renameFolder(viewer: RoomViewer, input: RenameRoomFolderInput) {
    const folder = await this.findFolder(input.folderId);
    await this.authorize(viewer, folder.roomId, 'editFolders');
    return this.tabs.renameFolder(folder.id, input.name.trim());
  }

  async deleteFolder(viewer: RoomViewer, folderId: string) {
    const folder = await this.findFolder(folderId);
    await this.authorize(viewer, folder.roomId, 'editFolders');
    await this.tabs.deleteFolder(folder.id);
  }

  async addBookmark(viewer: RoomViewer, input: AddRoomBookmarkInput) {
    const topLevelLink = input.kind === 'link' && input.folderId === null;
    await this.authorize(
      viewer,
      input.roomId,
      topLevelLink ? 'editTabs' : 'editFolders'
    );
    const state = await this.tabs.getState(input.roomId);
    if (
      input.folderId !== null &&
      !state.folders.some((folder) => folder.id === input.folderId)
    ) {
      throw roomTabError('NOT_FOUND');
    }
    if (topLevelLink && currentTabCount(state) >= MAX_ROOM_TABS) {
      throw roomTabError('TAB_LIMIT_REACHED');
    }
    if (currentItemCount(state) >= MAX_ROOM_BOOKMARKS) {
      throw roomTabError('BOOKMARK_LIMIT_REACHED');
    }

    const target = await this.resolveTarget(input);
    return this.tabs.addBookmark({
      organizationId: viewer.organizationId,
      roomId: input.roomId,
      folderId: input.folderId,
      kind: input.kind,
      title: target.title,
      emoji: input.emoji ?? null,
      url: target.url,
      canvasId: target.canvasId,
      fileId: target.fileId,
      createdById: viewer.userId,
    });
  }

  async updateBookmark(viewer: RoomViewer, input: UpdateRoomBookmarkInput) {
    const bookmark = await this.findBookmark(input.bookmarkId);
    await this.authorize(
      viewer,
      bookmark.roomId,
      bookmark.folderId === null ? 'editTabs' : 'editFolders'
    );
    const patch: RoomBookmarkPatch = {};
    if (input.title !== undefined) patch.title = input.title.trim();
    if (input.emoji !== undefined) patch.emoji = input.emoji;
    if (input.url !== undefined) {
      if (bookmark.kind !== 'link') {
        throw roomTabError('INVALID_TARGET');
      }
      parseHttpUrl(input.url);
      patch.url = input.url.trim();
    }
    return this.tabs.updateBookmark(bookmark.id, patch);
  }

  async moveBookmark(viewer: RoomViewer, input: MoveRoomBookmarkInput) {
    const bookmark = await this.findBookmark(input.bookmarkId);
    const touchesTopLevel =
      bookmark.folderId === null || input.folderId === null;
    await this.authorize(
      viewer,
      bookmark.roomId,
      touchesTopLevel ? 'editTabs' : 'editFolders'
    );
    if (input.folderId === null && bookmark.kind !== 'link') {
      throw roomTabError('INVALID_TARGET');
    }

    const state = await this.tabs.getState(bookmark.roomId);
    if (
      input.folderId !== null &&
      !state.folders.some((folder) => folder.id === input.folderId)
    ) {
      throw roomTabError('NOT_FOUND');
    }
    if (
      bookmark.folderId !== null &&
      input.folderId === null &&
      currentTabCount(state) >= MAX_ROOM_TABS
    ) {
      throw roomTabError('TAB_LIMIT_REACHED');
    }
    return this.tabs.moveBookmark(bookmark.id, input.folderId, input.position);
  }

  async removeBookmark(viewer: RoomViewer, bookmarkId: string) {
    const bookmark = await this.findBookmark(bookmarkId);
    await this.authorize(
      viewer,
      bookmark.roomId,
      bookmark.folderId === null ? 'editTabs' : 'editFolders'
    );
    await this.tabs.removeBookmark(bookmark.id);
  }

  private async findFolder(folderId: string) {
    const folder = await this.tabs.findFolder(folderId);
    if (!folder) throw roomTabError('NOT_FOUND');
    return folder;
  }

  private async findBookmark(bookmarkId: string) {
    const bookmark = await this.tabs.findBookmark(bookmarkId);
    if (!bookmark) throw roomTabError('NOT_FOUND');
    return bookmark;
  }

  /** A room the viewer cannot see is NOT_FOUND through `RoomsService.find`. */
  private async authorize(
    viewer: RoomViewer,
    roomId: string,
    action: TabAction
  ) {
    const room = await this.rooms.find(viewer, roomId);
    const denial = checkChannel(action, viewer.workspaceRole, room);
    if (denial) {
      throw roomTabError(
        denial === 'CHANNEL_ARCHIVED' ? 'CHANNEL_ARCHIVED' : 'FORBIDDEN'
      );
    }
  }

  private async resolveTarget(input: AddRoomBookmarkInput) {
    const title = input.title?.trim();
    switch (input.kind) {
      case 'link': {
        const url = parseHttpUrl(input.url);
        return {
          title: title || url.host,
          url: input.url.trim(),
          canvasId: null,
          fileId: null,
        };
      }
      case 'canvas': {
        const canvas = await this.tabs.findCanvasTarget(input.canvasId);
        if (!canvas || canvas.roomId !== input.roomId) {
          throw roomTabError('INVALID_TARGET');
        }
        return {
          title: title || canvas.title.trim() || 'Untitled',
          url: null,
          canvasId: canvas.id,
          fileId: null,
        };
      }
      case 'file': {
        const file = await this.tabs.findFileTarget(input.fileId);
        if (!file || file.roomId !== input.roomId) {
          throw roomTabError('INVALID_TARGET');
        }
        return {
          title: title || file.name.trim() || 'File',
          url: null,
          canvasId: null,
          fileId: file.id,
        };
      }
    }
  }
}
