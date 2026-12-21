import type {
  ActivityUrgency,
  FeedEntry,
  FeedFilter,
  FeedSource,
} from '@conduit/contract';
import { ONLINE_WINDOW_MS } from '@conduit/contract';
import type { Prisma } from '@generated/prisma/client';
import { Inject, Injectable } from '@nestjs/common';

import type {
  FeedRepository,
  UnrankedItem,
} from '@/feed/domain/feed.repository';
import {
  type AssignedIssue,
  issueAssignmentItemFor,
} from '@/feed/domain/feed-recipients';
import { PrismaService } from '@/infrastructure/database/prisma.service';

import {
  createActivityItems,
  fromPrismaKind,
  fromPrismaUrgency,
  PRISMA_KINDS,
  PRISMA_URGENCY,
} from './activity-items';

/**
 * An item in a room the caller left stays in the table but is hidden, as in the `feed` stream.
 * An assignment in a public channel shows without joining, since anyone in the workspace can be assigned there.
 */
const stillIn = (userId: string) =>
  ({
    OR: [
      { room: { members: { some: { userId } } } },
      {
        kind: 'ISSUE_ASSIGNED',
        room: { kind: 'CHANNEL', visibility: 'PUBLIC' },
      },
    ],
  }) satisfies Prisma.ActivityItemWhereInput;

/** An item matches if any source does. No sources matches every item. */
function fromSources(sources: FeedSource[]): Prisma.ActivityItemWhereInput {
  if (sources.length === 0) return {};
  return {
    OR: sources.map((source) =>
      source === 'dm'
        ? { room: { kind: 'DM' } }
        : { kind: PRISMA_KINDS[source] }
    ),
  };
}

/** The message, the actor's name, or a channel's name. A DM's `name` is its key, so it is not searched. */
function matching(q: string): Prisma.ActivityItemWhereInput {
  if (!q) return {};
  const contains = { contains: q, mode: 'insensitive' } as const;
  return {
    OR: [
      { message: { body: contains } },
      { actor: { name: contains } },
      { room: { kind: 'CHANNEL', name: contains } },
    ],
  };
}

/** The issue an assignment item points at, as it is now. Other items, and a deleted issue, have none. */
function assignedIssueOf(row: {
  kind: string;
  message: {
    issue: {
      id: string;
      number: number;
      title: string;
      status: NonNullable<FeedEntry['issue']>['status'];
      deletedAt: Date | null;
      room: { issuePrefix: string | null };
    } | null;
  } | null;
}): FeedEntry['issue'] {
  const issue = row.message?.issue;
  if (row.kind !== PRISMA_KINDS.issue_assigned || !issue) return undefined;
  if (issue.deletedAt || !issue.room.issuePrefix) return undefined;
  return {
    id: issue.id,
    key: `${issue.room.issuePrefix}-${issue.number}`,
    title: issue.title,
    status: issue.status,
  };
}

@Injectable()
export class PrismaFeedRepository implements FeedRepository {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  async recipientLookup(input: {
    organizationId: string;
    roomId: string;
    parentId?: string;
    here: boolean;
    now: Date;
  }) {
    const [members, online, replies] = await Promise.all([
      this.db.roomMember.findMany({
        where: {
          roomId: input.roomId,
          user: { members: { some: { organizationId: input.organizationId } } },
        },
        select: { userId: true },
      }),
      input.here
        ? this.db.presence.findMany({
            where: {
              organizationId: input.organizationId,
              away: false,
              lastActiveAt: {
                gt: new Date(input.now.getTime() - ONLINE_WINDOW_MS),
              },
            },
            select: { userId: true },
          })
        : [],
      input.parentId
        ? this.db.message.findMany({
            where: { parentId: input.parentId, deletedAt: null },
            select: { authorId: true },
            distinct: ['authorId'],
          })
        : [],
    ]);

    return {
      memberIds: members.map((row) => row.userId),
      onlineIds: online.map((row) => row.userId),
      repliers: replies.map((row) => row.authorId),
    };
  }

  async list(input: {
    userId: string;
    organizationId: string;
    filter: FeedFilter;
    sources: FeedSource[];
    q: string;
    before?: string;
    limit: number;
  }) {
    const cursor = input.before
      ? await this.db.activityItem.findFirst({
          where: { id: input.before, userId: input.userId },
          select: { id: true, createdAt: true },
        })
      : null;
    if (input.before && !cursor) return null;

    const rows = await this.db.activityItem.findMany({
      where: {
        userId: input.userId,
        organizationId: input.organizationId,
        ...(input.filter === 'unread' && { readAt: null }),
        AND: [
          stillIn(input.userId),
          fromSources(input.sources),
          matching(input.q),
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
      include: {
        room: { select: { id: true, name: true, kind: true } },
        actor: { select: { id: true, name: true, image: true } },
        message: {
          select: {
            id: true,
            parentId: true,
            body: true,
            deletedAt: true,
            issue: {
              select: {
                id: true,
                number: true,
                title: true,
                status: true,
                deletedAt: true,
                room: { select: { issuePrefix: true } },
              },
            },
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
    });

    const entries = rows.slice(0, input.limit).map(
      (row): FeedEntry => ({
        id: row.id,
        kind: fromPrismaKind(row.kind),
        room: {
          id: row.room.id,
          // A DM stores its key in `name`, and shows no name.
          name: row.room.kind === 'DM' ? '' : row.room.name,
          kind: row.room.kind === 'DM' ? 'dm' : 'channel',
        },
        actor: row.actor,
        message: row.message
          ? {
              id: row.message.id,
              parentId: row.message.parentId,
              body: row.message.body,
              deletedAt: row.message.deletedAt,
            }
          : undefined,
        issue: assignedIssueOf(row),
        emoji: row.emoji ?? undefined,
        urgency: row.urgency ? fromPrismaUrgency(row.urgency) : undefined,
        urgencyReason: row.urgencyReason ?? undefined,
        readAt: row.readAt,
        createdAt: row.createdAt,
      })
    );
    return { entries, hasMore: rows.length > input.limit };
  }

  async markRead(userId: string, ids: string[]) {
    await this.db.activityItem.updateMany({
      where: { userId, id: { in: ids }, readAt: null },
      data: { readAt: new Date() },
    });
  }

  async markUnread(userId: string, ids: string[]) {
    await this.db.activityItem.updateMany({
      where: { userId, id: { in: ids }, readAt: { not: null } },
      data: { readAt: null },
    });
  }

  async markAllRead(userId: string, organizationId: string) {
    await this.db.activityItem.updateMany({
      where: { userId, organizationId, readAt: null, ...stillIn(userId) },
      data: { readAt: new Date() },
    });
  }

  async markReadThroughPosition({
    roomIds,
    userId,
  }: {
    roomIds: string[];
    userId: string;
  }) {
    const now = new Date();
    // One statement for every room, because the position to compare with differs per room.
    // The conversation shows top-level messages and replies sent to the channel, not other thread replies.
    await this.db.$executeRaw`
      UPDATE "ActivityItem" a SET "readAt" = ${now}, "updatedAt" = ${now}
      FROM "ReadState" rs, "Message" m
      WHERE a."userId" = ${userId} AND a."channelId" = ANY(${roomIds}) AND a."kind" = 'MENTION' AND a."readAt" IS NULL
        AND rs."channelId" = a."channelId" AND rs."userId" = a."userId"
        AND m."id" = a."messageId" AND m."createdAt" <= rs."lastReadAt"
        AND (m."parentId" IS NULL OR m."alsoSentToChannel")`;
  }

  async unranked(input: {
    userId: string;
    organizationId: string;
    limit: number;
  }) {
    const rows = await this.db.activityItem.findMany({
      where: {
        userId: input.userId,
        organizationId: input.organizationId,
        ...stillIn(input.userId),
        kind: { in: ['MENTION', 'THREAD_REPLY'] },
        readAt: null,
        urgency: null,
        message: { deletedAt: null },
      },
      select: {
        id: true,
        kind: true,
        actorId: true,
        message: {
          select: { body: true, mentionedUserIds: true, createdAt: true },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: input.limit,
    });

    return rows.flatMap(({ message, ...row }): UnrankedItem[] =>
      message
        ? [
            {
              id: row.id,
              kind: row.kind === 'MENTION' ? 'mention' : 'thread_reply',
              actorId: row.actorId,
              body: message.body,
              mentionedUserIds: message.mentionedUserIds,
              sentAt: message.createdAt,
            },
          ]
        : []
    );
  }

  async setUrgency(
    userId: string,
    ratings: { id: string; urgency: ActivityUrgency; reason: string }[]
  ) {
    await this.db.$transaction(
      ratings.map(({ id, urgency, reason }) =>
        this.db.activityItem.updateMany({
          where: { id, userId },
          data: { urgency: PRISMA_URGENCY[urgency], urgencyReason: reason },
        })
      )
    );
  }

  async recordIssueAssignment(change: {
    issueId: string;
    revision: number;
    assigneeId: string;
  }) {
    return this.db.$transaction(async (tx) => {
      // Locks the card, then the issue, the order issue update and delete take,
      // so the two cannot deadlock. A deletion in flight is waited for and seen.
      const [card] = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "Message"
        WHERE "issueId" = ${change.issueId} AND "deletedAt" IS NULL
        FOR KEY SHARE`;
      if (!card) return false;
      const [issue] = await tx.$queryRaw<Omit<AssignedIssue, 'rootId'>[]>`
        SELECT i."organizationId", i."channelId" AS "roomId", e."actorId"
        FROM "Issue" i
        JOIN "IssueEvent" e ON e."issueId" = i."id" AND e."revision" = ${change.revision}
        WHERE i."id" = ${change.issueId} AND i."deletedAt" IS NULL
        FOR SHARE OF i`;
      const item =
        issue && issueAssignmentItemFor({ ...issue, rootId: card.id }, change);
      if (!item) return false;
      const { count } = await createActivityItems(tx, [item]);
      return count > 0;
    });
  }

  async userNames(userIds: string[]) {
    const users = await this.db.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, name: true },
    });
    return new Map(users.map((user) => [user.id, user.name]));
  }
}
