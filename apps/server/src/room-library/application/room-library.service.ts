import {
  canCanvas,
  type CanvasAction,
  checkChannel,
  type LibraryItem,
  type ListRoomLibraryInput,
  type ListRoomLibraryOutput,
  type Room,
  ROOM_LIBRARY_PAGE_DEFAULT,
} from '@conduit/contract';
import { Inject, Injectable } from '@nestjs/common';

import {
  decodeLibraryCursor,
  encodeLibraryCursor,
} from '@/room-library/domain/library-cursor';
import {
  RoomLibraryRepository,
  type StoredLibraryItem,
} from '@/room-library/domain/room-library.repository';
import { roomError } from '@/rooms/domain/room-errors';
import { RoomsRepository } from '@/rooms/domain/rooms.repository';
import type { WorkspaceViewer } from '@/workspaces/domain/workspace-viewer';

@Injectable()
export class RoomLibraryService {
  constructor(
    @Inject(RoomLibraryRepository)
    private readonly library: RoomLibraryRepository,
    @Inject(RoomsRepository) private readonly rooms: RoomsRepository
  ) {}

  async list(
    viewer: WorkspaceViewer,
    input: ListRoomLibraryInput
  ): Promise<ListRoomLibraryOutput> {
    const room = await this.readableRoom(viewer, input.roomId);
    const { items, hasMore } = await this.library.list({
      roomId: room.id,
      filter: input.filter,
      query: input.query || undefined,
      sort: input.sort,
      // A cursor that is not ours starts from the first page.
      cursor: input.cursor ? decodeLibraryCursor(input.cursor) : null,
      limit: input.limit ?? ROOM_LIBRARY_PAGE_DEFAULT,
    });
    const last = items.at(-1);
    return {
      items: items.map((item) => this.withAccess(viewer, room, item)),
      nextCursor:
        hasMore && last
          ? encodeLibraryCursor({ at: last.createdAt, id: last.sortId })
          : null,
    };
  }

  /** A room the viewer cannot see is `NOT_FOUND`, so private channels do not leak. */
  private async readableRoom(viewer: WorkspaceViewer, roomId: string) {
    const room = await this.rooms.find(viewer, roomId);
    if (!room || checkChannel('view', viewer.workspaceRole, room)) {
      throw roomError('NOT_FOUND');
    }
    return room;
  }

  private withAccess(
    viewer: WorkspaceViewer,
    room: Room,
    { entry }: StoredLibraryItem
  ): LibraryItem {
    if (entry.kind !== 'canvas') return entry;
    const policy = {
      createdById: entry.canvas.createdById,
      channel: room,
      membership: null,
    };
    const can = (action: CanvasAction) => canCanvas(action, viewer, policy);
    return {
      ...entry,
      canvas: {
        ...entry.canvas,
        access: {
          edit: can('edit'),
          comment: can('comment'),
          manageSharing: can('manageSharing'),
          delete: can('delete'),
        },
      },
    };
  }
}
