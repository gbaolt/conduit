import {
  type RoomBookmark,
  type RoomBookmarkKind,
  type RoomTabLayout,
  RoomTabLayoutSchema,
} from '@conduit/contract';
import {
  Prisma,
  type RoomBookmarkKind as RoomBookmarkKindRow,
} from '@generated/prisma/client';
import { Inject, Injectable } from '@nestjs/common';

import { PrismaService } from '@/infrastructure/database/prisma.service';
import type {
  NewRoomBookmark,
  NewRoomFolder,
  RoomBookmarkPatch,
  RoomTabsRepository,
  RoomTabsSnapshot,
} from '@/room-tabs/domain/room-tabs.repository';
import { roomTabError } from '@/room-tabs/domain/room-tabs-errors';

const folderSelect = {
  id: true,
  roomId: true,
  name: true,
  createdAt: true,
} as const;

const bookmarkSelect = {
  id: true,
  roomId: true,
  folderId: true,
  kind: true,
  title: true,
  emoji: true,
  url: true,
  canvasId: true,
  fileId: true,
  position: true,
  createdAt: true,
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.RoomBookmarkSelect;

const bookmarkOrder = [
  { position: 'asc' },
  { createdAt: 'asc' },
] satisfies Prisma.RoomBookmarkOrderByWithRelationInput[];

const EMPTY_LAYOUT: RoomTabLayout = { order: [], hidden: [] };

const kindFromRow: Record<RoomBookmarkKindRow, RoomBookmarkKind> = {
  LINK: 'link',
  CANVAS: 'canvas',
  FILE: 'file',
};

const kindToRow: Record<RoomBookmarkKind, RoomBookmarkKindRow> = {
  link: 'LINK',
  canvas: 'CANVAS',
  file: 'FILE',
};

type BookmarkRow = Prisma.RoomBookmarkGetPayload<{
  select: typeof bookmarkSelect;
}>;

const toBookmark = (row: BookmarkRow): RoomBookmark => ({
  ...row,
  kind: kindFromRow[row.kind],
});

const toLayout = (value: unknown): RoomTabLayout => {
  const parsed = RoomTabLayoutSchema.safeParse(value);
  return parsed.success ? parsed.data : EMPTY_LAYOUT;
};

// The only unique a folder create or rename can hit is (roomId, name).
function rethrowNameTaken(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  ) {
    throw roomTabError('NAME_TAKEN');
  }
  throw error;
}

export type BookmarkSibling = { id: string; position: number };

/** Computes the clamped target position and the minimal sibling renumbers for a bookmark move. */
export function planBookmarkMove(input: {
  bookmarkId: string;
  targetFolderId: string | null;
  position: number;
  targetSiblings: readonly BookmarkSibling[];
  sourceSiblings?: readonly BookmarkSibling[];
}) {
  const movedPosition = Math.max(
    0,
    Math.min(input.position, input.targetSiblings.length)
  );
  const siblingUpdates: BookmarkSibling[] = [];

  for (const [index, sibling] of input.targetSiblings.entries()) {
    const next = index < movedPosition ? index : index + 1;
    if (sibling.position !== next) {
      siblingUpdates.push({ id: sibling.id, position: next });
    }
  }

  for (const [next, sibling] of (input.sourceSiblings ?? []).entries()) {
    if (sibling.position !== next) {
      siblingUpdates.push({ id: sibling.id, position: next });
    }
  }

  return { movedPosition, siblingUpdates };
}

/** Room tab layouts, folders, and bookmarks. Returns contract types, so no Prisma row leaves this file. */
@Injectable()
export class PrismaRoomTabsRepository implements RoomTabsRepository {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  async getState(roomId: string): Promise<RoomTabsSnapshot> {
    const [room, folders, bookmarks, canvases] = await Promise.all([
      this.db.room.findUniqueOrThrow({
        where: { id: roomId },
        select: { tabLayout: true, kind: true, issuePrefix: true },
      }),
      this.db.roomFolder.findMany({
        where: { roomId },
        select: folderSelect,
        orderBy: { createdAt: 'asc' },
      }),
      this.db.roomBookmark.findMany({
        where: { roomId },
        select: bookmarkSelect,
        orderBy: bookmarkOrder,
      }),
      this.db.canvas.findMany({
        where: { roomId, deletedAt: null },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    return {
      layout: toLayout(room.tabLayout),
      roomKind: room.kind === 'CHANNEL' ? 'channel' : 'dm',
      issuePrefix: room.kind === 'CHANNEL' ? room.issuePrefix : null,
      folders,
      bookmarks: bookmarks.map(toBookmark),
      roomCanvasIds: canvases.map((canvas) => canvas.id),
    };
  }

  async setLayout(roomId: string, layout: RoomTabLayout) {
    const row = await this.db.room.update({
      where: { id: roomId },
      data: { tabLayout: layout },
      select: { tabLayout: true },
    });
    return toLayout(row.tabLayout);
  }

  findFolder(folderId: string) {
    return this.db.roomFolder.findUnique({
      where: { id: folderId },
      select: folderSelect,
    });
  }

  createFolder(input: NewRoomFolder) {
    return this.db.roomFolder
      .create({ data: input, select: folderSelect })
      .catch(rethrowNameTaken);
  }

  renameFolder(folderId: string, name: string) {
    return this.db.roomFolder
      .update({ where: { id: folderId }, data: { name }, select: folderSelect })
      .catch(rethrowNameTaken);
  }

  /** The folder's bookmarks go with it through `onDelete: Cascade`. */
  async deleteFolder(folderId: string) {
    await this.db.roomFolder.delete({ where: { id: folderId } });
  }

  async findBookmark(bookmarkId: string) {
    const row = await this.db.roomBookmark.findUnique({
      where: { id: bookmarkId },
      select: bookmarkSelect,
    });
    return row && toBookmark(row);
  }

  findCanvasTarget(canvasId: string) {
    return this.db.canvas.findFirst({
      where: { id: canvasId, deletedAt: null },
      select: { id: true, roomId: true, title: true },
    });
  }

  findFileTarget(fileId: string) {
    return this.db.file.findFirst({
      where: {
        id: fileId,
        status: 'READY',
        messageId: { not: null },
        deletedAt: null,
      },
      select: { id: true, roomId: true, name: true },
    });
  }

  async addBookmark(input: NewRoomBookmark) {
    const last = await this.db.roomBookmark.aggregate({
      where: { roomId: input.roomId, folderId: input.folderId },
      _max: { position: true },
    });
    const row = await this.db.roomBookmark.create({
      data: {
        ...input,
        kind: kindToRow[input.kind],
        position: (last._max.position ?? -1) + 1,
      },
      select: bookmarkSelect,
    });
    return toBookmark(row);
  }

  async updateBookmark(bookmarkId: string, patch: RoomBookmarkPatch) {
    const row = await this.db.roomBookmark.update({
      where: { id: bookmarkId },
      data: patch,
      select: bookmarkSelect,
    });
    return toBookmark(row);
  }

  async moveBookmark(
    bookmarkId: string,
    folderId: string | null,
    position: number
  ) {
    return this.db.$transaction(async (tx) => {
      const moving = await tx.roomBookmark.findUniqueOrThrow({
        where: { id: bookmarkId },
        select: { roomId: true, folderId: true },
      });
      const siblingsIn = (container: string | null) =>
        tx.roomBookmark.findMany({
          where: {
            roomId: moving.roomId,
            folderId: container,
            id: { not: bookmarkId },
          },
          select: { id: true, position: true },
          orderBy: bookmarkOrder,
        });

      const [targetSiblings, sourceSiblings] = await Promise.all([
        siblingsIn(folderId),
        moving.folderId !== folderId
          ? siblingsIn(moving.folderId)
          : Promise.resolve([]),
      ]);

      const plan = planBookmarkMove({
        bookmarkId,
        targetFolderId: folderId,
        position,
        targetSiblings,
        sourceSiblings,
      });

      const [moved] = await Promise.all([
        tx.roomBookmark.update({
          where: { id: bookmarkId },
          data: { folderId, position: plan.movedPosition },
          select: bookmarkSelect,
        }),
        ...plan.siblingUpdates.map((update) =>
          tx.roomBookmark.update({
            where: { id: update.id },
            data: { position: update.position },
          })
        ),
      ]);

      return toBookmark(moved);
    });
  }

  async removeBookmark(bookmarkId: string) {
    await this.db.roomBookmark.delete({ where: { id: bookmarkId } });
  }
}
