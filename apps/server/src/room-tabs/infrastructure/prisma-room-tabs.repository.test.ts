import { describe, expect, it } from 'vitest';

import type { PrismaService } from '@/infrastructure/database/prisma.service';

import { PrismaRoomTabsRepository } from './prisma-room-tabs.repository';

const ROOM_ID = 'room';

type BookmarkRow = {
  id: string;
  roomId: string;
  folderId: string | null;
  position: number;
  createdAt: Date;
};

/** Just enough of a Prisma transaction client to run `moveBookmark` over rows held in memory. */
function prismaOver(rows: BookmarkRow[]) {
  const row = (id: string) => {
    const found = rows.find((candidate) => candidate.id === id);
    if (!found) throw new Error(`No row ${id}`);
    return found;
  };
  const tx = {
    roomBookmark: {
      findUniqueOrThrow: ({ where }: { where: { id: string } }) =>
        Promise.resolve({
          ...row(where.id),
          kind: 'LINK',
          title: 'Link',
          emoji: null,
          url: 'https://example.com',
          canvasId: null,
          fileId: null,
          createdBy: null,
        }),
      findMany: ({
        where,
      }: {
        where: { roomId: string; folderId: string | null; id: { not: string } };
      }) =>
        Promise.resolve(
          rows
            .filter(
              (candidate) =>
                candidate.roomId === where.roomId &&
                candidate.folderId === where.folderId &&
                candidate.id !== where.id.not
            )
            .sort(
              (a, b) =>
                a.position - b.position ||
                a.createdAt.getTime() - b.createdAt.getTime()
            )
        ),
      update: ({
        where,
        data,
      }: {
        where: { id: string };
        data: { folderId?: string | null; position: number };
      }) => {
        Object.assign(row(where.id), data);
        return Promise.resolve(row(where.id));
      },
    },
  };
  return {
    $transaction: (run: (client: typeof tx) => Promise<unknown>) => run(tx),
  } as unknown as PrismaService;
}

describe('PrismaRoomTabsRepository moveBookmark', () => {
  const bookmark = (
    id: string,
    folderId: string | null,
    position: number
  ): BookmarkRow => ({
    id,
    roomId: ROOM_ID,
    folderId,
    position,
    createdAt: new Date(0),
  });

  const layoutOf = (rows: BookmarkRow[], folderId: string | null) =>
    rows
      .filter((candidate) => candidate.folderId === folderId)
      .sort((a, b) => a.position - b.position)
      .map(({ id, position }) => ({ id, position }));

  it('renumbers a folder from 0 when a bookmark moves within it', async () => {
    const rows = [
      bookmark('a', 'f1', 0),
      bookmark('b', 'f1', 1),
      bookmark('c', 'f1', 2),
      bookmark('d', 'f1', 3),
    ];

    await new PrismaRoomTabsRepository(prismaOver(rows)).moveBookmark(
      'd',
      'f1',
      1
    );

    expect(layoutOf(rows, 'f1')).toEqual([
      { id: 'a', position: 0 },
      { id: 'd', position: 1 },
      { id: 'b', position: 2 },
      { id: 'c', position: 3 },
    ]);
  });

  it('renumbers both folders from 0 when a bookmark moves between them', async () => {
    const rows = [
      bookmark('a', 'f1', 0),
      bookmark('b', 'f1', 1),
      bookmark('c', 'f1', 2),
      bookmark('x', 'f2', 0),
      bookmark('y', 'f2', 1),
    ];

    const moved = await new PrismaRoomTabsRepository(
      prismaOver(rows)
    ).moveBookmark('b', 'f2', 1);

    expect(moved).toMatchObject({ id: 'b', folderId: 'f2', position: 1 });
    expect(layoutOf(rows, 'f1')).toEqual([
      { id: 'a', position: 0 },
      { id: 'c', position: 1 },
    ]);
    expect(layoutOf(rows, 'f2')).toEqual([
      { id: 'x', position: 0 },
      { id: 'b', position: 1 },
      { id: 'y', position: 2 },
    ]);
  });

  it('closes gaps left behind and clamps a position past the end', async () => {
    const rows = [
      bookmark('a', 'f1', 0),
      bookmark('b', 'f1', 4),
      bookmark('c', 'f1', 9),
      bookmark('t', null, 7),
    ];

    await new PrismaRoomTabsRepository(prismaOver(rows)).moveBookmark(
      'b',
      null,
      99
    );

    expect(layoutOf(rows, 'f1')).toEqual([
      { id: 'a', position: 0 },
      { id: 'c', position: 1 },
    ]);
    expect(layoutOf(rows, null)).toEqual([
      { id: 't', position: 0 },
      { id: 'b', position: 1 },
    ]);
  });
});
