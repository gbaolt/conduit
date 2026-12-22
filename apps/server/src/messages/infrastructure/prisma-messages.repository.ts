import { randomUUID } from 'node:crypto';

import type {
  LinkPreview,
  Message,
  MessageFile,
  ReactionSummary,
} from '@conduit/contract';
import { Prisma } from '@generated/prisma/client';
import { Inject, Injectable } from '@nestjs/common';

import type { NewActivityItem } from '@/feed/domain/feed.repository';
import { createActivityItems } from '@/feed/infrastructure/activity-items';
import { PrismaService } from '@/infrastructure/database/prisma.service';
import { messageError } from '@/messages/domain/message-errors';
import { messageLinksIn } from '@/messages/domain/message-links';
import type {
  MessageMentions,
  MessagesRepository,
} from '@/messages/domain/messages.repository';
import { markForSearch } from '@/search/infrastructure/mark-for-search';

import { attachFiles } from './attach-files';
import { softDeleteMessages } from './soft-delete-messages';

export const messageIssueInclude = {
  issue: { select: { assigneeId: true } },
} as const;

type MessageRow = Prisma.MessageGetPayload<object> & {
  issue?: { assigneeId: string | null } | null;
};

export function toMessage(row: MessageRow): Message {
  return {
    id: row.id,
    roomId: row.roomId,
    authorId: row.authorId,
    clientId: row.clientId,
    parentId: row.parentId,
    issueId: row.issueId,
    issueAssigneeId: row.issue?.assigneeId ?? null,
    alsoSentToChannel: row.alsoSentToChannel,
    body: row.body,
    mentionedUserIds: row.mentionedUserIds,
    mentionsChannel: row.mentionsChannel,
    mentionsHere: row.mentionsHere,
    reactions: row.reactions as ReactionSummary,
    replyCount: row.replyCount,
    lastReplyAt: row.lastReplyAt,
    linkPreview: row.linkPreview as LinkPreview | null,
    files: row.files as MessageFile[],
    pinnedAt: row.pinnedAt,
    pinnedById: row.pinnedById,
    editedAt: row.editedAt,
    deletedAt: row.deletedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mentionColumns(mentions: MessageMentions) {
  return {
    mentionedUserIds: mentions.userIds,
    mentionsChannel: mentions.channel,
    mentionsHere: mentions.here,
  };
}

/**
 * Writes the body's links for the room's Files & links tab. They keep the message's original `createdAt`, so an edit
 * does not move them in the tab.
 */
async function writeLinks(
  tx: Prisma.TransactionClient,
  message: Pick<MessageRow, 'id' | 'roomId' | 'body' | 'createdAt'>
) {
  const links = messageLinksIn(message.body);
  if (links.length === 0) return;
  await tx.messageLink.createMany({
    data: links.map((link) => ({
      ...link,
      messageId: message.id,
      roomId: message.roomId,
      createdAt: message.createdAt,
    })),
  });
}

/** Message rows. Returns contract types, so no Prisma row leaves this file. */
@Injectable()
export class PrismaMessagesRepository implements MessagesRepository {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  async list(roomId: string, page: { before?: string; limit: number }) {
    const cursor = page.before
      ? await this.db.message.findUnique({
          where: { id: page.before },
          select: { id: true, roomId: true, createdAt: true },
        })
      : null;
    if (page.before && cursor?.roomId !== roomId) {
      return null;
    }

    const rows = await this.db.message.findMany({
      where: {
        roomId,
        AND: [
          { OR: [{ parentId: null }, { alsoSentToChannel: true }] },
          { OR: [{ deletedAt: null }, { replyCount: { gt: 0 } }] },
          cursor
            ? {
                OR: [
                  { createdAt: { lt: cursor.createdAt } },
                  { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                ],
              }
            : {},
        ],
      },
      include: messageIssueInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
    });

    return {
      messages: rows.slice(0, page.limit).map(toMessage),
      hasMore: rows.length > page.limit,
    };
  }

  async listReplies(
    roomId: string,
    parentId: string,
    page: { before?: string; limit: number }
  ) {
    const cursor = page.before
      ? await this.db.message.findUnique({
          where: { id: page.before },
          select: { id: true, parentId: true, createdAt: true },
        })
      : null;
    if (page.before && cursor?.parentId !== parentId) {
      return null;
    }

    const rows = await this.db.message.findMany({
      where: {
        roomId,
        parentId,
        deletedAt: null,
        ...(cursor && {
          OR: [
            { createdAt: { lt: cursor.createdAt } },
            { createdAt: cursor.createdAt, id: { lt: cursor.id } },
          ],
        }),
      },
      include: messageIssueInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
    });

    return {
      messages: rows.slice(0, page.limit).map(toMessage),
      hasMore: rows.length > page.limit,
    };
  }

  async listForSummary(
    roomId: string,
    range: { threadId?: string; from?: Date; to?: Date; limit: number }
  ) {
    const rows = await this.db.message.findMany({
      where: {
        roomId,
        deletedAt: null,
        createdAt: { gte: range.from, lt: range.to },
        OR: range.threadId
          ? [{ id: range.threadId }, { parentId: range.threadId }]
          : [{ parentId: null }, { alsoSentToChannel: true }],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: range.limit,
    });
    return rows.reverse().map(toMessage);
  }

  async listForCatchUp(input: {
    userId: string;
    roomIds: string[];
    itemRoomIds: string[];
    limit: number;
  }) {
    const { userId, limit } = input;
    const [members, reads, items] = await Promise.all([
      this.db.roomMember.findMany({
        where: { userId, roomId: { in: input.roomIds } },
        select: { roomId: true, joinedAt: true },
      }),
      this.db.readState.findMany({
        where: { userId, roomId: { in: input.roomIds } },
        select: { roomId: true, lastReadAt: true },
      }),
      this.db.activityItem.findMany({
        where: {
          userId,
          roomId: { in: input.itemRoomIds },
          kind: { in: ['MENTION', 'THREAD_REPLY'] },
          readAt: null,
          messageId: { not: null },
        },
        select: { messageId: true },
      }),
    ]);
    const readAt = new Map(reads.map((read) => [read.roomId, read.lastReadAt]));
    const itemMessageIds = items.flatMap((item) => item.messageId ?? []);

    const [unread, behindItems] = await Promise.all([
      members.length === 0
        ? []
        : this.db.message.findMany({
            where: {
              deletedAt: null,
              authorId: { not: userId },
              // The conversation shows top-level messages and replies sent to the channel, not other thread replies.
              AND: [{ OR: [{ parentId: null }, { alsoSentToChannel: true }] }],
              OR: members.map((member) => ({
                roomId: member.roomId,
                createdAt: { gt: readAt.get(member.roomId) ?? member.joinedAt },
              })),
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: limit,
          }),
      this.db.message.findMany({
        where: { id: { in: itemMessageIds }, deletedAt: null },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
      }),
    ]);

    const rows = new Map(
      [...unread, ...behindItems].map((row) => [row.id, row])
    );
    return {
      messages: [...rows.values()]
        .sort(
          (a, b) =>
            a.createdAt.getTime() - b.createdAt.getTime() ||
            Number(a.id > b.id) - Number(a.id < b.id)
        )
        .map(toMessage),
      itemMessageIds: behindItems.map((row) => row.id),
    };
  }

  async find(messageId: string) {
    const row = await this.db.message.findUnique({
      where: { id: messageId },
      include: messageIssueInclude,
    });
    return row && toMessage(row);
  }

  async send(input: {
    roomId: string;
    authorId: string;
    clientId: string;
    body: string;
    mentions: MessageMentions;
    fileIds?: string[];
    parentId?: string;
    alsoSentToChannel?: boolean;
    items: (message: Message) => NewActivityItem[];
  }) {
    const key = {
      authorId_clientId: {
        authorId: input.authorId,
        clientId: input.clientId,
      },
    };
    const id = randomUUID();
    const now = new Date();
    const fileIds = input.fileIds ?? [];
    const links = messageLinksIn(input.body);
    const alsoSentToChannel = input.alsoSentToChannel ?? false;
    const provisional: Message = {
      id,
      roomId: input.roomId,
      authorId: input.authorId,
      clientId: input.clientId,
      parentId: input.parentId ?? null,
      issueId: null,
      alsoSentToChannel,
      body: input.body,
      mentionedUserIds: input.mentions.userIds,
      mentionsChannel: input.mentions.channel,
      mentionsHere: input.mentions.here,
      reactions: {},
      replyCount: 0,
      lastReplyAt: null,
      linkPreview: null,
      files: [],
      pinnedAt: null,
      pinnedById: null,
      editedAt: null,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    const activityItems = input.items(provisional);

    // Plain top-level message: one atomic SQL CTE without an interactive transaction.
    if (
      !input.parentId &&
      fileIds.length === 0 &&
      links.length === 0 &&
      activityItems.length === 0
    ) {
      const rows = await this.db.$queryRaw<(MessageRow & { txid: string })[]>`
        WITH inserted AS (
          INSERT INTO "Message" (
            "id", "channelId", "authorId", "clientId", "body",
            "alsoSentToChannel", "mentionedUserIds", "mentionsChannel", "mentionsHere",
            "createdAt", "updatedAt"
          )
          VALUES (
            ${id}, ${input.roomId}, ${input.authorId}, ${input.clientId}, ${input.body},
            ${alsoSentToChannel}, ${input.mentions.userIds}::text[], ${input.mentions.channel}, ${input.mentions.here},
            ${now}, ${now}
          )
          ON CONFLICT ("authorId", "clientId") DO NOTHING
          RETURNING
            "id",
            "channelId" AS "roomId",
            "authorId",
            "clientId",
            "parentId",
            "issueId",
            "alsoSentToChannel",
            "body",
            "mentionedUserIds",
            "mentionsChannel",
            "mentionsHere",
            "reactions",
            "replyCount",
            "lastReplyAt",
            "linkPreview",
            "files",
            "pinnedAt",
            "pinnedById",
            "editedAt",
            "deletedAt",
            "createdAt",
            "updatedAt"
        ),
        room_upd AS (
          UPDATE "Channel"
          SET "lastMessageAt" = GREATEST(COALESCE("lastMessageAt", inserted."createdAt"), inserted."createdAt")
          FROM inserted
          WHERE "Channel"."id" = inserted."roomId"
        ),
        search_upd AS (
          INSERT INTO "SearchSync" ("kind", "targetId", "organizationId", "dueAt", "attempts")
          SELECT 'MESSAGE'::"SearchSyncKind", inserted."id", c."organizationId", now(), 0
          FROM inserted
          JOIN "Channel" c ON c."id" = inserted."roomId"
          ON CONFLICT ("kind", "targetId")
          DO UPDATE SET "dueAt" = now(), "attempts" = 0, "lastError" = NULL
        )
        SELECT inserted.*, pg_current_xact_id()::text AS "txid"
        FROM inserted
      `;
      if (rows.length === 0) {
        const existing = await this.db.message.findUniqueOrThrow({
          where: key,
        });
        return { message: toMessage(existing), txid: null };
      }
      const { txid, ...row } = rows[0]!;
      return { message: toMessage(row), txid };
    }

    return this.db.$transaction(async (tx) => {
      if (input.parentId) {
        // Issue deletion takes the same root lock before deleting its replies.
        const [root] = await tx.$queryRaw<{ deletedAt: Date | null }[]>`
          SELECT "deletedAt" FROM "Message"
          WHERE "id" = ${input.parentId} AND "issueId" IS NOT NULL
          FOR UPDATE
        `;
        if (root?.deletedAt) throw messageError('NOT_FOUND');
      }
      const insertedRows = await tx.$queryRaw<MessageRow[]>`
        INSERT INTO "Message" (
          "id", "channelId", "authorId", "clientId", "body",
          "parentId", "alsoSentToChannel",
          "mentionedUserIds", "mentionsChannel", "mentionsHere",
          "createdAt", "updatedAt"
        )
        VALUES (
          ${id}, ${input.roomId}, ${input.authorId}, ${input.clientId}, ${input.body},
          ${input.parentId ?? null}, ${alsoSentToChannel},
          ${input.mentions.userIds}::text[], ${input.mentions.channel}, ${input.mentions.here},
          ${now}, ${now}
        )
        ON CONFLICT ("authorId", "clientId") DO NOTHING
        RETURNING
          "id",
          "channelId" AS "roomId",
          "authorId",
          "clientId",
          "parentId",
          "issueId",
          "alsoSentToChannel",
          "body",
          "mentionedUserIds",
          "mentionsChannel",
          "mentionsHere",
          "reactions",
          "replyCount",
          "lastReplyAt",
          "linkPreview",
          "files",
          "pinnedAt",
          "pinnedById",
          "editedAt",
          "deletedAt",
          "createdAt",
          "updatedAt"
      `;
      if (insertedRows.length === 0) {
        const existing = await tx.message.findUniqueOrThrow({ where: key });
        return { message: toMessage(existing), txid: null };
      }
      const inserted = insertedRows[0]!;
      const files = await attachFiles(tx, {
        fileIds,
        messageId: inserted.id,
        roomId: input.roomId,
        authorId: input.authorId,
      });
      const row =
        files.length === 0
          ? inserted
          : await tx.message.update({
              where: { id: inserted.id },
              data: { files },
            });

      if (!row.parentId || row.alsoSentToChannel) {
        await tx.room.update({
          where: { id: input.roomId },
          data: { lastMessageAt: row.createdAt },
        });
      }
      if (row.parentId) {
        // An atomic increment, so two replies at once both count.
        await tx.message.update({
          where: { id: row.parentId },
          data: { replyCount: { increment: 1 }, lastReplyAt: row.createdAt },
        });
      }
      await createActivityItems(tx, input.items(toMessage(row)));
      await writeLinks(tx, row);
      await markForSearch(tx, row.roomId, [
        { kind: 'message', targetId: row.id },
        ...files.map((file) => ({ kind: 'file' as const, targetId: file.id })),
      ]);
      const [{ txid }] = await tx.$queryRaw<
        [{ txid: string }]
      >`SELECT pg_current_xact_id()::text AS txid`;
      return { message: toMessage(row), txid };
    });
  }

  async edit(
    messageId: string,
    body: string,
    mentions: MessageMentions,
    mentionItems: NewActivityItem[]
  ) {
    return this.db.$transaction(async (tx) => {
      const row = await tx.message.update({
        where: { id: messageId },
        data: { body, editedAt: new Date(), ...mentionColumns(mentions) },
      });
      // shortcut: a thread member who loses their mention loses the item instead of falling back to THREAD_REPLY.
      await tx.activityItem.deleteMany({
        where: {
          messageId,
          kind: 'MENTION',
          userId: { notIn: mentionItems.map((item) => item.userId) },
        },
      });
      await createActivityItems(tx, mentionItems);
      await tx.messageLink.deleteMany({ where: { messageId } });
      await writeLinks(tx, row);
      await markForSearch(tx, row.roomId, [
        { kind: 'message', targetId: row.id },
      ]);
      return toMessage(row);
    });
  }

  async markDeleted(messageId: string) {
    await this.db.$transaction(async (tx) => {
      const { parentId, roomId } = await tx.message.findUniqueOrThrow({
        where: { id: messageId },
        select: { parentId: true, roomId: true },
      });
      if (parentId) {
        // Issue deletion also locks the card before any reply.
        await tx.$queryRaw`SELECT id FROM "Message" WHERE id = ${parentId} AND "issueId" IS NOT NULL FOR UPDATE`;
      }
      const deleted = await softDeleteMessages(tx, roomId, messageId, 'single');
      if (!deleted) return;
      if (parentId) {
        await tx.message.updateMany({
          where: { id: parentId, replyCount: { gt: 0 } },
          data: { replyCount: { decrement: 1 } },
        });
      }
    });
  }

  async updateReactions(
    messageId: string,
    update: (current: ReactionSummary) => ReactionSummary | null,
    activity?: { add: NewActivityItem } | { remove: string }
  ) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Message" WHERE "id" = ${messageId} FOR UPDATE`;
      const row = await tx.message.findUniqueOrThrow({
        where: { id: messageId },
        include: messageIssueInclude,
      });

      const current = row.reactions as ReactionSummary;
      const next = update(current);
      if (!next) return null;
      if (next === current) return toMessage(row);

      if (activity && 'add' in activity) {
        await createActivityItems(tx, [activity.add]);
      } else if (activity) {
        await tx.activityItem.deleteMany({ where: { key: activity.remove } });
      }
      return toMessage(
        await tx.message.update({
          where: { id: messageId },
          data: { reactions: next },
          include: messageIssueInclude,
        })
      );
    });
  }

  async setPinned(messageId: string, pinnedById: string | null) {
    const row = await this.db.message.update({
      where: { id: messageId },
      data: pinnedById
        ? { pinnedAt: new Date(), pinnedById }
        : { pinnedAt: null, pinnedById: null },
      include: messageIssueInclude,
    });
    return toMessage(row);
  }

  async setLinkPreview(
    messageId: string,
    preview: LinkPreview | null,
    onlyIfBody?: string
  ) {
    const { count } = await this.db.message.updateMany({
      where: { id: messageId, deletedAt: null, body: onlyIfBody },
      data: { linkPreview: preview ?? Prisma.DbNull },
    });
    return count === 0 ? null : this.find(messageId);
  }

  async listPinned(roomId: string) {
    const rows = await this.db.message.findMany({
      where: { roomId, pinnedAt: { not: null }, deletedAt: null },
      include: messageIssueInclude,
      orderBy: [{ pinnedAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map(toMessage);
  }
}
