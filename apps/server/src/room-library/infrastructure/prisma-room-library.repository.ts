import {
  type Canvas,
  CanvasCoverPresetSchema,
  LinkPreviewSchema,
  type ListedFile,
} from '@conduit/contract';
import { Prisma } from '@generated/prisma/client';
import { Inject, Injectable } from '@nestjs/common';

import { PrismaService } from '@/infrastructure/database/prisma.service';
import type {
  ListRoomLibraryQuery,
  RoomLibraryRepository,
  StoredLibraryEntry,
  StoredLibraryItem,
} from '@/room-library/domain/room-library.repository';

const UNKNOWN_SHARER = { id: '', name: 'Unknown' };

const person = { select: { id: true, name: true, image: true } } as const;
const room = {
  select: { id: true, name: true, kind: true, visibility: true },
} as const;
const fileInclude = {
  room,
  uploader: person,
  message: { select: { id: true, parentId: true } },
} as const;
const canvasSelect = {
  id: true,
  organizationId: true,
  roomId: true,
  title: true,
  icon: true,
  coverPreset: true,
  createdById: true,
  createdBy: { select: { id: true, name: true } },
  updatedBy: { select: { name: true } },
  createdAt: true,
  updatedAt: true,
  room: { select: { name: true, kind: true } },
} as const satisfies Prisma.CanvasSelect;
const linkSelect = {
  messageId: true,
  position: true,
  url: true,
  domain: true,
  createdAt: true,
  message: {
    select: {
      linkPreview: true,
      author: { select: { id: true, name: true } },
    },
  },
} as const satisfies Prisma.MessageLinkSelect;

type FileRow = Prisma.FileGetPayload<{ include: typeof fileInclude }>;
type CanvasRow = Prisma.CanvasGetPayload<{ select: typeof canvasSelect }>;
type LinkRow = Prisma.MessageLinkGetPayload<{ select: typeof linkSelect }>;

/** One row of the page query: what an item is, how to load it, and where it sorts. */
type PageRow = {
  kind: StoredLibraryEntry['kind'];
  refId: string;
  position: number | null;
  createdAt: Date;
  sortId: string;
};

const toRoomKind = (kind: 'CHANNEL' | 'DM') =>
  kind === 'DM' ? ('dm' as const) : ('channel' as const);

const toRoom = (row: FileRow['room']) => ({
  id: row.id,
  // A DM stores its key in `name`, and shows no name.
  name: row.kind === 'DM' ? '' : row.name,
  kind: toRoomKind(row.kind),
  visibility:
    row.kind === 'DM' || row.visibility === 'PRIVATE'
      ? ('private' as const)
      : ('public' as const),
});

function toFile(row: FileRow): ListedFile | null {
  if (!row.message) return null;
  return {
    id: row.id,
    name: row.name,
    contentType: row.contentType,
    size: row.size,
    width: row.width,
    height: row.height,
    messageId: row.message.id,
    parentId: row.message.parentId,
    room: toRoom(row.room),
    uploader: row.uploader,
    createdAt: row.createdAt,
  };
}

function toCanvas(row: CanvasRow): Omit<Canvas, 'access'> {
  return {
    id: row.id,
    organizationId: row.organizationId,
    roomId: row.roomId,
    roomKind: row.room && toRoomKind(row.room.kind),
    // A DM stores its key in `name`, and shows no name.
    roomName: row.room?.kind === 'CHANNEL' ? row.room.name : null,
    title: row.title,
    icon: row.icon,
    // A preset dropped from the contract reads as no cover rather than failing the response.
    coverPreset:
      CanvasCoverPresetSchema.safeParse(row.coverPreset).data ?? null,
    createdById: row.createdById,
    updatedByName: row.updatedBy?.name ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** The title the message's link preview gives this URL, if the preview is for it. */
function linkTitle(row: LinkRow) {
  const preview = LinkPreviewSchema.safeParse(row.message.linkPreview).data;
  return preview?.url === row.url ? preview.title : null;
}

const escapeLike = (text: string) => text.replace(/[\\%_]/g, '\\$&');

const linkKey = (messageId: string, position: number) =>
  `${messageId}:${position}`;

/** The files, canvases, and links of one room. */
@Injectable()
export class PrismaRoomLibraryRepository implements RoomLibraryRepository {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  async list(input: ListRoomLibraryQuery) {
    const rows = await this.db.$queryRaw<PageRow[]>(pageQuery(input));
    const page = rows.slice(0, input.limit);
    // From the page query, not the hydrated items, so a page whose rows were all deleted since still leads on.
    const last = page.at(-1);
    return {
      items: await this.hydrate(page),
      next:
        rows.length > input.limit && last
          ? { at: last.createdAt, id: last.sortId }
          : null,
    };
  }

  /** Loads the page's items with one query per kind, whatever the page size, and keeps the page's order. */
  private async hydrate(page: PageRow[]): Promise<StoredLibraryItem[]> {
    const idsOf = (kind: PageRow['kind']) =>
      page.filter((row) => row.kind === kind).map((row) => row.refId);
    const linkRows = page.filter((row) => row.kind === 'link');
    const [files, canvases, links] = await Promise.all([
      this.db.file.findMany({
        where: { id: { in: idsOf('file') } },
        include: fileInclude,
      }),
      this.db.canvas.findMany({
        where: { id: { in: idsOf('canvas') } },
        select: canvasSelect,
      }),
      this.db.messageLink.findMany({
        where: {
          OR: linkRows.map((row) => ({
            messageId: row.refId,
            position: row.position ?? 0,
          })),
        },
        select: linkSelect,
      }),
    ]);
    const fileById = new Map(files.map((row) => [row.id, row]));
    const canvasById = new Map(canvases.map((row) => [row.id, row]));
    const linkByKey = new Map(
      links.map((row) => [linkKey(row.messageId, row.position), row])
    );

    // A row deleted since the page query is left out.
    return page.flatMap((row): StoredLibraryItem[] => {
      const entry = toEntry(row);
      return entry
        ? [{ entry, sortId: row.sortId, createdAt: row.createdAt }]
        : [];
    });

    function toEntry(row: PageRow): StoredLibraryEntry | null {
      switch (row.kind) {
        case 'file': {
          const fileRow = fileById.get(row.refId);
          const file = fileRow && toFile(fileRow);
          return file ? { kind: 'file', file } : null;
        }
        case 'canvas': {
          const canvas = canvasById.get(row.refId);
          return canvas
            ? {
                kind: 'canvas',
                canvas: toCanvas(canvas),
                sharedBy: canvas.createdBy ?? UNKNOWN_SHARER,
                sharedAt: canvas.createdAt,
              }
            : null;
        }
        case 'link': {
          const link = linkByKey.get(linkKey(row.refId, row.position ?? 0));
          return link
            ? {
                kind: 'link',
                url: link.url,
                title: linkTitle(link),
                domain: link.domain,
                messageId: link.messageId,
                sharedBy: link.message.author,
                sharedAt: link.createdAt,
              }
            : null;
        }
      }
    }
  }
}

/**
 * One page of the room's files, canvases, and links, merged by `(createdAt, sortId)`. Every value from the caller is a
 * bound parameter. Only the constants below are written into the text.
 */
function pageQuery({
  organizationId,
  roomId,
  filter,
  query,
  sort,
  cursor,
  limit,
}: ListRoomLibraryQuery) {
  const pattern = query ? `%${escapeLike(query)}%` : null;
  const matches = (...columns: Prisma.Sql[]) =>
    pattern
      ? Prisma.sql`AND (${Prisma.join(
          columns.map((column) => Prisma.sql`${column} ILIKE ${pattern}`),
          ' OR '
        )})`
      : Prisma.empty;

  const files = Prisma.sql`
    SELECT 'file'::text AS "kind", f."id" AS "refId", NULL::int AS "position",
           f."createdAt" AS "createdAt", f."id" COLLATE "C" AS "sortId"
    FROM "File" f
    JOIN "Message" m ON m."id" = f."messageId"
    WHERE f."organizationId" = ${organizationId}
      AND f."channelId" = ${roomId}
      AND f."status" = 'READY'
      AND f."deletedAt" IS NULL
      AND m."deletedAt" IS NULL
      ${
        filter === 'media'
          ? Prisma.sql`AND (f."contentType" LIKE 'image/%' OR f."contentType" LIKE 'video/%')`
          : Prisma.empty
      }
      ${matches(Prisma.sql`f."name"`)}`;
  const canvases = Prisma.sql`
    SELECT 'canvas'::text AS "kind", c."id" AS "refId", NULL::int AS "position",
           c."createdAt" AS "createdAt", c."id" COLLATE "C" AS "sortId"
    FROM "Canvas" c
    WHERE c."organizationId" = ${organizationId}
      AND c."channelId" = ${roomId}
      AND c."deletedAt" IS NULL
      ${matches(Prisma.sql`c."title"`)}`;
  const links = Prisma.sql`
    SELECT 'link'::text AS "kind", l."messageId" AS "refId", l."position" AS "position",
           l."createdAt" AS "createdAt",
           (l."messageId" || ':' || l."position"::text) COLLATE "C" AS "sortId"
    FROM "MessageLink" l
    JOIN "Message" m ON m."id" = l."messageId"
    WHERE l."channelId" = ${roomId}
      AND m."deletedAt" IS NULL
      ${matches(
        Prisma.sql`l."url"`,
        Prisma.sql`CASE WHEN m."linkPreview"->>'url' = l."url" THEN m."linkPreview"->>'title' END`
      )}`;

  const sources = {
    all: [files, canvases, links],
    files: [files, canvases],
    media: [files],
    links: [links],
  }[filter];
  const newest = sort === 'newest';
  const after = cursor
    ? Prisma.sql`WHERE ("createdAt", "sortId") ${Prisma.raw(newest ? '<' : '>')}
        (${cursor.at.toISOString()}::timestamp, ${cursor.id}::text COLLATE "C")`
    : Prisma.empty;
  const direction = Prisma.raw(newest ? 'DESC' : 'ASC');

  return Prisma.sql`
    SELECT "kind", "refId", "position", "createdAt", "sortId"
    FROM (${Prisma.join(
      sources.map((source) => Prisma.sql`(${source})`),
      ' UNION ALL '
    )}) AS "library"
    ${after}
    ORDER BY "createdAt" ${direction}, "sortId" ${direction}
    LIMIT ${limit + 1}`;
}
