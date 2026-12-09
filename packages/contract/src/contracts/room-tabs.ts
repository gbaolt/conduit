import { oc } from '@orpc/contract';
import { openapi } from '@orpc/openapi';
import { z } from 'zod';

import { RoomIdInputSchema } from '@/schemas/rooms';
import {
  AddRoomBookmarkInputSchema,
  CreateRoomFolderInputSchema,
  MAX_ROOM_BOOKMARKS,
  MAX_ROOM_TABS,
  MoveRoomBookmarkInputSchema,
  RenameRoomFolderInputSchema,
  RoomBookmarkIdInputSchema,
  RoomBookmarkSchema,
  RoomFolderIdInputSchema,
  RoomFolderSchema,
  RoomTabLayoutSchema,
  RoomTabsStateSchema,
  SetRoomTabLayoutInputSchema,
  UpdateRoomBookmarkInputSchema,
} from '@/schemas/room-tabs';

export const roomTabErrors = {
  NOT_FOUND: { status: 404, message: 'Not found.' },
  FORBIDDEN: {
    status: 403,
    message: 'You do not have permission to edit tabs here.',
  },
  CHANNEL_ARCHIVED: {
    status: 409,
    message: 'This channel is archived.',
  },
  NAME_TAKEN: {
    status: 409,
    message: 'A folder with that name already exists here.',
  },
  TAB_LIMIT_REACHED: {
    status: 409,
    message: `A channel can have at most ${MAX_ROOM_TABS} tabs.`,
  },
  BOOKMARK_LIMIT_REACHED: {
    status: 409,
    message: `A channel can have at most ${MAX_ROOM_BOOKMARKS} bookmarks and folders.`,
  },
  INVALID_TARGET: {
    status: 400,
    message: 'That item cannot be bookmarked here.',
  },
} as const;

const {
  NOT_FOUND,
  FORBIDDEN,
  CHANNEL_ARCHIVED,
  NAME_TAKEN,
  TAB_LIMIT_REACHED,
  BOOKMARK_LIMIT_REACHED,
  INVALID_TARGET,
} = roomTabErrors;

export const getRoomTabsContract = oc
  .meta(openapi({ method: 'GET', path: '/rooms/{roomId}/tabs' }))
  .errors({ NOT_FOUND })
  .input(RoomIdInputSchema)
  .output(RoomTabsStateSchema);

export const setRoomTabLayoutContract = oc
  .meta(openapi({ method: 'PUT', path: '/rooms/{roomId}/tabs/layout' }))
  .errors({ NOT_FOUND, FORBIDDEN, CHANNEL_ARCHIVED, TAB_LIMIT_REACHED })
  .input(SetRoomTabLayoutInputSchema)
  .output(RoomTabLayoutSchema);

export const createRoomFolderContract = oc
  .meta(openapi({ method: 'POST', path: '/rooms/{roomId}/folders' }))
  .errors({
    NOT_FOUND,
    FORBIDDEN,
    CHANNEL_ARCHIVED,
    NAME_TAKEN,
    TAB_LIMIT_REACHED,
    BOOKMARK_LIMIT_REACHED,
  })
  .input(CreateRoomFolderInputSchema)
  .output(RoomFolderSchema);

export const renameRoomFolderContract = oc
  .meta(openapi({ method: 'PATCH', path: '/room-folders/{folderId}' }))
  .errors({ NOT_FOUND, FORBIDDEN, CHANNEL_ARCHIVED, NAME_TAKEN })
  .input(RenameRoomFolderInputSchema)
  .output(RoomFolderSchema);

export const deleteRoomFolderContract = oc
  .meta(openapi({ method: 'DELETE', path: '/room-folders/{folderId}' }))
  .errors({ NOT_FOUND, FORBIDDEN, CHANNEL_ARCHIVED })
  .input(RoomFolderIdInputSchema)
  .output(z.void());

export const addRoomBookmarkContract = oc
  .meta(openapi({ method: 'POST', path: '/rooms/{roomId}/bookmarks' }))
  .errors({
    NOT_FOUND,
    FORBIDDEN,
    CHANNEL_ARCHIVED,
    TAB_LIMIT_REACHED,
    BOOKMARK_LIMIT_REACHED,
    INVALID_TARGET,
  })
  .input(AddRoomBookmarkInputSchema)
  .output(RoomBookmarkSchema);

export const updateRoomBookmarkContract = oc
  .meta(openapi({ method: 'PATCH', path: '/room-bookmarks/{bookmarkId}' }))
  .errors({ NOT_FOUND, FORBIDDEN, CHANNEL_ARCHIVED, INVALID_TARGET })
  .input(UpdateRoomBookmarkInputSchema)
  .output(RoomBookmarkSchema);

export const moveRoomBookmarkContract = oc
  .meta(openapi({ method: 'POST', path: '/room-bookmarks/{bookmarkId}/move' }))
  .errors({
    NOT_FOUND,
    FORBIDDEN,
    CHANNEL_ARCHIVED,
    TAB_LIMIT_REACHED,
    INVALID_TARGET,
  })
  .input(MoveRoomBookmarkInputSchema)
  .output(RoomBookmarkSchema);

export const removeRoomBookmarkContract = oc
  .meta(openapi({ method: 'DELETE', path: '/room-bookmarks/{bookmarkId}' }))
  .errors({ NOT_FOUND, FORBIDDEN, CHANNEL_ARCHIVED })
  .input(RoomBookmarkIdInputSchema)
  .output(z.void());
