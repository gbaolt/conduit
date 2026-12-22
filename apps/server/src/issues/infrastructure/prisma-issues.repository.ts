import { createHash } from 'node:crypto';

import {
  type CreateIssueInput,
  type EnableIssuesInput,
  type GetIssueInput,
  type Issue,
  type IssueEvent,
  type IssueHistoryInput,
  type ListIssuesInput,
  MAX_ROOM_TABS,
  type PolicyChannel,
  resolveRoomTabItems,
  roomTabLayoutOf,
  RoomTabLayoutSchema,
  type UpdateIssueInput,
  type WorkspaceRole,
} from '@conduit/contract';
import {
  type ChannelAudience as ChannelAudienceRow,
  type ChannelVisibility as ChannelVisibilityRow,
  type NotifyLevel as NotifyLevelRow,
  Prisma,
  type RoomKind as RoomKindRow,
  type RoomRole as RoomRoleRow,
} from '@generated/prisma/client';
import { Inject, Injectable } from '@nestjs/common';

import { PrismaService } from '@/infrastructure/database/prisma.service';
import { softDeleteMessages } from '@/messages/infrastructure/soft-delete-messages';
import { toMembership } from '@/rooms/infrastructure/prisma-rooms.repository';
import { markForSearch } from '@/search/infrastructure/mark-for-search';

import { issueError } from '../domain/issue-errors';
import type {
  IssueChanges,
  IssueRoom,
  IssueScope,
  IssuesRepository,
  IssuesSession,
} from '../domain/issues.repository';
import {
  issueCursor,
  issueCursorWhere,
  issueOrder,
  issueSide,
  rankBetween,
} from './issue-order';

const include = {
  room: { select: { issuePrefix: true } },
  root: { select: { id: true } },
  labels: { include: { label: true }, orderBy: { labelId: 'asc' } },
} satisfies Prisma.IssueInclude;
type IssueRow = Prisma.IssueGetPayload<{ include: typeof include }>;

function toIssue(row: IssueRow): Issue {
  if (!row.root || !row.room.issuePrefix) throw issueError('NOT_FOUND');
  return {
    id: row.id,
    roomId: row.roomId,
    number: row.number,
    key: `${row.room.issuePrefix}-${row.number}`,
    creatorId: row.creatorId,
    rootId: row.root.id,
    sourceMessageId: row.sourceMessageId,
    title: row.title,
    description: row.description,
    status: row.status,
    rank: row.rank,
    priority: row.priority,
    assigneeId: row.assigneeId,
    dueDate: row.dueDate?.toISOString().slice(0, 10) ?? null,
    labels: row.labels.map(({ label }) => ({
      id: label.id,
      name: label.name,
      color: label.color,
    })),
    revision: row.revision,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function readable(scope: IssueScope): Prisma.RoomWhereInput {
  return {
    organizationId: scope.organizationId,
    OR: [
      { kind: 'CHANNEL', visibility: 'PUBLIC' },
      { members: { some: { userId: scope.userId } } },
    ],
  };
}

/** A term that reads as an issue ID, such as `eng-42`, as its prefix and number. */
function issueKeyOf(term: string) {
  const match = /^([a-z][a-z0-9]{0,15})-([1-9][0-9]{0,9})$/i.exec(term);
  const number = match ? Number(match[2]) : 0;
  return match && number <= 2147483647
    ? { prefix: match[1]!.toUpperCase(), number }
    : null;
}

// Cap distinct search terms per query so each list request builds a bounded WHERE clause.
const ISSUE_SEARCH_TERMS_MAX = 8;

function searchTerms(query: string): string[] {
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const raw of query.split(/\s+/)) {
    if (!raw) continue;
    const key = raw.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    terms.push(raw);
    if (terms.length >= ISSUE_SEARCH_TERMS_MAX) break;
  }
  return terms;
}

function termWhere(term: string): Prisma.IssueWhereInput {
  const key = issueKeyOf(term);
  const contains = { contains: term, mode: 'insensitive' } as const;
  return {
    OR: [
      { title: contains },
      { description: contains },
      ...(key
        ? [{ number: key.number, room: { issuePrefix: key.prefix } }]
        : []),
    ],
  };
}

const asJson = (changes: IssueChanges): Prisma.InputJsonObject =>
  JSON.parse(JSON.stringify(changes)) as Prisma.InputJsonObject;
const date = (value: string | null) =>
  value === null ? null : new Date(`${value}T00:00:00.000Z`);

class PrismaIssuesSession implements IssuesSession {
  constructor(private readonly tx: Prisma.TransactionClient) {}

  async lockOrder(roomId: string) {
    const key = `issue-order:${roomId}`;
    await this.tx
      .$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  }

  async role(scope: IssueScope): Promise<WorkspaceRole | null> {
    const member = await this.tx.member.findFirst({
      where: {
        organizationId: scope.organizationId,
        userId: scope.userId,
        deactivation: null,
      },
      select: { role: true },
    });
    if (!member) return null;
    const roles = member.role.split(',').map((role) => role.trim());
    if (roles.includes('owner')) return 'owner';
    return roles.includes('admin') ? 'admin' : 'member';
  }

  async room(
    scope: IssueScope,
    roomId: string,
    lock = false
  ): Promise<IssueRoom | null> {
    if (lock)
      await this.tx
        .$queryRaw`SELECT "id" FROM "Channel" WHERE "id" = ${roomId} AND "organizationId" = ${scope.organizationId} FOR UPDATE`;
    const row = await this.tx.room.findFirst({
      where: { id: roomId, organizationId: scope.organizationId },
      include: { members: { where: { userId: scope.userId } } },
    });
    if (!row) return null;
    const member = row.members[0];
    const audience = (value: 'EVERYONE' | 'MANAGERS') =>
      value === 'EVERYONE' ? 'everyone' : 'managers';
    const policy: PolicyChannel = {
      kind: row.kind === 'CHANNEL' ? 'channel' : 'dm',
      visibility:
        row.kind === 'CHANNEL' && row.visibility === 'PUBLIC'
          ? 'public'
          : 'private',
      isDefault: row.defaultForOrganizationId !== null,
      archivedAt: row.archivedAt,
      permissions: {
        post: audience(row.postAudience),
        reply: audience(row.replyAudience),
        tabs: audience(row.tabAudience),
        mentionEveryone: audience(row.mentionEveryoneAudience),
      },
      membership: member ? toMembership(member) : null,
    };
    return {
      id: row.id,
      prefix: row.issuePrefix,
      policy,
      layout: RoomTabLayoutSchema.parse(row.tabLayout),
    };
  }

  async loadForWrite(
    scope: IssueScope,
    id: string
  ): Promise<{
    stored: { issue: Issue; requestHash: string; deletedAt: Date | null };
    room: IssueRoom;
    workspaceRole: WorkspaceRole | null;
  } | null> {
    // Rebalancing can update peers, so take the room lock before any issue or message lock.
    await this.tx.$executeRaw`
      SELECT pg_advisory_xact_lock(hashtextextended('issue-order:' || "channelId", 0))
      FROM "Issue" WHERE "id" = ${id} AND "organizationId" = ${scope.organizationId}
    `;
    type WriteLoadRow = {
      id: string;
      roomId: string;
      number: number;
      creatorId: string;
      requestHash: string;
      sourceMessageId: string | null;
      title: string;
      description: string;
      status: Issue['status'];
      rank: number;
      priority: Issue['priority'];
      assigneeId: string | null;
      dueDate: Date | null;
      revision: number;
      createdAt: Date;
      updatedAt: Date;
      deletedAt: Date | null;
      rootId: string;
      issuePrefix: string | null;
      roomKind: RoomKindRow;
      roomVisibility: ChannelVisibilityRow;
      roomDefaultForOrganizationId: string | null;
      roomArchivedAt: Date | null;
      roomPostAudience: ChannelAudienceRow;
      roomReplyAudience: ChannelAudienceRow;
      roomTabAudience: ChannelAudienceRow;
      roomMentionEveryoneAudience: ChannelAudienceRow;
      roomTabLayout: unknown;
      memberRole: RoomRoleRow | null;
      memberStarredAt: Date | null;
      memberSectionId: string | null;
      memberNotify: NotifyLevelRow | null;
      memberMutedAt: Date | null;
      memberClosedAt: Date | null;
      workspaceMemberRole: string | null;
      deactivatedMemberId: string | null;
      labels: Issue['labels'];
    };

    const rows = await this.tx.$queryRaw<WriteLoadRow[]>`
      SELECT
        i."id",
        i."channelId" AS "roomId",
        i."number",
        i."creatorId",
        i."requestHash",
        i."sourceMessageId",
        i."title",
        i."description",
        i."status",
        i."rank",
        i."priority",
        i."assigneeId",
        i."dueDate",
        i."revision",
        i."createdAt",
        i."updatedAt",
        i."deletedAt",
        m."id" AS "rootId",
        c."issuePrefix",
        c."kind" AS "roomKind",
        c."visibility" AS "roomVisibility",
        c."defaultForOrganizationId" AS "roomDefaultForOrganizationId",
        c."archivedAt" AS "roomArchivedAt",
        c."postAudience" AS "roomPostAudience",
        c."replyAudience" AS "roomReplyAudience",
        c."tabAudience" AS "roomTabAudience",
        c."mentionEveryoneAudience" AS "roomMentionEveryoneAudience",
        c."tabLayout" AS "roomTabLayout",
        cm."role" AS "memberRole",
        cm."starredAt" AS "memberStarredAt",
        cm."sectionId" AS "memberSectionId",
        cm."notify" AS "memberNotify",
        cm."mutedAt" AS "memberMutedAt",
        cm."closedAt" AS "memberClosedAt",
        wm."role" AS "workspaceMemberRole",
        md."memberId" AS "deactivatedMemberId",
        COALESCE(
          (
            SELECT jsonb_agg(
              jsonb_build_object('id', l."id", 'name', l."name", 'color', l."color")
              ORDER BY ll."labelId" ASC
            )
            FROM "IssueLabelLink" ll
            JOIN "IssueLabel" l ON l."id" = ll."labelId"
            WHERE ll."issueId" = i."id"
          ),
          '[]'::jsonb
        ) AS "labels"
      FROM "Message" m
      JOIN "Issue" i ON m."issueId" = i."id"
      JOIN "Channel" c ON c."id" = i."channelId" AND c."organizationId" = i."organizationId"
      LEFT JOIN "ChannelMember" cm
        ON cm."channelId" = c."id" AND cm."userId" = ${scope.userId}
      LEFT JOIN "Member" wm
        ON wm."organizationId" = ${scope.organizationId} AND wm."userId" = ${scope.userId}
      LEFT JOIN "MemberDeactivation" md
        ON md."memberId" = wm."id"
      WHERE i."id" = ${id} AND i."organizationId" = ${scope.organizationId}
      LIMIT 1
      FOR UPDATE OF m, i
    `;
    const row = rows[0];
    if (!row || !row.issuePrefix) return null;

    let workspaceRole: WorkspaceRole | null = null;
    if (row.workspaceMemberRole && !row.deactivatedMemberId) {
      const roles = row.workspaceMemberRole
        .split(',')
        .map((role) => role.trim());
      if (roles.includes('owner')) workspaceRole = 'owner';
      else workspaceRole = roles.includes('admin') ? 'admin' : 'member';
    }

    const audience = (value: ChannelAudienceRow) =>
      value === 'EVERYONE' ? 'everyone' : 'managers';
    const policy: PolicyChannel = {
      kind: row.roomKind === 'CHANNEL' ? 'channel' : 'dm',
      visibility:
        row.roomKind === 'CHANNEL' && row.roomVisibility === 'PUBLIC'
          ? 'public'
          : 'private',
      isDefault: row.roomDefaultForOrganizationId !== null,
      archivedAt: row.roomArchivedAt,
      permissions: {
        post: audience(row.roomPostAudience),
        reply: audience(row.roomReplyAudience),
        tabs: audience(row.roomTabAudience),
        mentionEveryone: audience(row.roomMentionEveryoneAudience),
      },
      membership: row.memberRole
        ? toMembership({
            role: row.memberRole,
            starredAt: row.memberStarredAt,
            sectionId: row.memberSectionId,
            notify: row.memberNotify,
            mutedAt: row.memberMutedAt,
            closedAt: row.memberClosedAt,
          })
        : null,
    };

    return {
      stored: {
        issue: {
          id: row.id,
          roomId: row.roomId,
          number: row.number,
          key: `${row.issuePrefix}-${row.number}`,
          creatorId: row.creatorId,
          rootId: row.rootId,
          sourceMessageId: row.sourceMessageId,
          title: row.title,
          description: row.description,
          status: row.status,
          rank: row.rank,
          priority: row.priority,
          assigneeId: row.assigneeId,
          dueDate: row.dueDate
            ? new Date(row.dueDate).toISOString().slice(0, 10)
            : null,
          labels: row.labels,
          revision: row.revision,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        },
        requestHash: row.requestHash,
        deletedAt: row.deletedAt,
      },
      room: {
        id: row.roomId,
        prefix: row.issuePrefix,
        policy,
        layout: RoomTabLayoutSchema.parse(row.roomTabLayout),
      },
      workspaceRole,
    };
  }

  async find(scope: IssueScope, input: GetIssueInput) {
    const where: Prisma.IssueWhereInput = {
      organizationId: scope.organizationId,
    };
    if ('id' in input) where.id = input.id;
    else {
      const [prefix, number] = input.key.split('-');
      where.number = Number(number);
      where.room = { issuePrefix: prefix };
    }
    const row = await this.tx.issue.findFirst({ where, include });
    if (!row) return null;
    return {
      issue: toIssue(row),
      requestHash: row.requestHash,
      deletedAt: row.deletedAt,
    };
  }

  async findRequest(scope: IssueScope, requestKey: string) {
    const key = JSON.stringify([
      scope.organizationId,
      scope.userId,
      requestKey,
    ]);
    await this.tx
      .$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
    const row = await this.tx.issue.findUnique({
      where: {
        organizationId_creatorId_requestKey: {
          organizationId: scope.organizationId,
          creatorId: scope.userId,
          requestKey,
        },
      },
      include,
    });
    return row
      ? {
          issue: toIssue(row),
          requestHash: row.requestHash,
          deletedAt: row.deletedAt,
        }
      : null;
  }

  async source(scope: IssueScope, id: string, lock = false) {
    if (lock)
      await this.tx
        .$queryRaw`SELECT "id" FROM "Message" WHERE "id" = ${id} FOR SHARE`;
    const row = await this.tx.message.findFirst({
      where: {
        id,
        deletedAt: null,
        room: readable(scope),
        OR: [{ parentId: null }, { parent: { deletedAt: null } }],
      },
      select: { id: true, roomId: true, updatedAt: true, body: true },
    });
    return row
      ? {
          id: row.id,
          roomId: row.roomId,
          revision: createHash('sha256')
            .update(`${row.updatedAt.toISOString()}\n${row.body}`)
            .digest('hex'),
        }
      : null;
  }

  async redactSources(scope: IssueScope, issues: Issue[]) {
    const ids = [
      ...new Set(
        issues.flatMap((issue) =>
          issue.sourceMessageId ? [issue.sourceMessageId] : []
        )
      ),
    ];
    if (!ids.length) return issues;
    const rows = await this.tx.message.findMany({
      where: {
        id: { in: ids },
        deletedAt: null,
        room: readable(scope),
        OR: [{ parentId: null }, { parent: { deletedAt: null } }],
      },
      select: { id: true },
    });
    const visible = new Set(rows.map((row) => row.id));
    return issues.map((issue) =>
      issue.sourceMessageId && !visible.has(issue.sourceMessageId)
        ? { ...issue, sourceMessageId: null }
        : issue
    );
  }

  async assignable(scope: IssueScope, room: IssueRoom, userId: string) {
    const member = await this.tx.member.findFirst({
      where: {
        organizationId: scope.organizationId,
        userId,
        deactivation: null,
      },
      select: { id: true },
    });
    if (!member) return false;
    return (
      room.policy.visibility === 'public' ||
      !!(await this.tx.roomMember.findUnique({
        where: { roomId_userId: { roomId: room.id, userId } },
        select: { userId: true },
      }))
    );
  }

  async enable(scope: IssueScope, input: EnableIssuesInput, room: IssueRoom) {
    if (room.prefix && room.prefix !== input.prefix)
      throw issueError('ISSUE_PREFIX_TAKEN', { field: 'prefix' });
    const collision = await this.tx.room.findFirst({
      where: {
        organizationId: scope.organizationId,
        issuePrefix: input.prefix,
        id: { not: room.id },
      },
      select: { id: true },
    });
    if (collision) throw issueError('ISSUE_PREFIX_TAKEN', { field: 'prefix' });
    const [canvases, folders, bookmarks] = await Promise.all([
      this.tx.canvas.findMany({
        where: { roomId: room.id, deletedAt: null },
        select: { id: true },
      }),
      this.tx.roomFolder.findMany({
        where: { roomId: room.id },
        select: { id: true },
      }),
      this.tx.roomBookmark.findMany({
        where: { roomId: room.id },
        select: { id: true, folderId: true, canvasId: true },
      }),
    ]);
    const tabs = resolveRoomTabItems({
      layout: {
        ...room.layout,
        hidden: room.layout.hidden.filter((key) => key !== 'issues'),
      },
      roomKind: 'channel',
      issuePrefix: input.prefix,
      roomCanvasIds: canvases.map((row) => row.id),
      folders,
      bookmarks,
    });
    if (tabs.length > MAX_ROOM_TABS) throw issueError('TAB_LIMIT_REACHED');
    try {
      await this.tx.room.update({
        where: { id: room.id },
        data: { issuePrefix: input.prefix, tabLayout: roomTabLayoutOf(tabs) },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw issueError('ISSUE_PREFIX_TAKEN', { field: 'prefix' });
      throw error;
    }
    return { roomId: room.id, prefix: input.prefix };
  }

  async list(scope: IssueScope, input: ListIssuesInput) {
    const filters = input.filters;
    const where: Prisma.IssueWhereInput = {
      organizationId: scope.organizationId,
      deletedAt: null,
      room: { ...readable(scope), kind: 'CHANNEL' },
      roomId: input.scope === 'room' ? input.roomId : undefined,
      creatorId: input.scope === 'created' ? scope.userId : undefined,
      AND: [
        issueCursorWhere(input.cursor),
        ...(input.scope === 'assigned' ? [{ assigneeId: scope.userId }] : []),
        ...(input.scope === 'unassigned' ? [{ assigneeId: null }] : []),
        ...(filters?.assigneeId !== undefined
          ? [{ assigneeId: filters.assigneeId }]
          : []),
        ...(filters?.query ? searchTerms(filters.query).map(termWhere) : []),
      ],
      status: filters?.status,
      priority: filters?.priority,
      labels: filters?.labelId
        ? { some: { labelId: filters.labelId } }
        : undefined,
      dueDate:
        filters?.dueFrom || filters?.dueTo
          ? {
              gte: filters?.dueFrom
                ? (date(filters.dueFrom) ?? undefined)
                : undefined,
              lte: filters?.dueTo
                ? (date(filters.dueTo) ?? undefined)
                : undefined,
            }
          : undefined,
    };
    const rows = await this.tx.issue.findMany({
      where,
      include,
      orderBy: issueOrder,
      take: input.limit + 1,
    });
    const issues = rows.slice(0, input.limit).map(toIssue);
    return {
      issues,
      nextCursor:
        rows.length > input.limit ? issueCursor(rows[input.limit - 1]!) : null,
    };
  }

  async history(input: IssueHistoryInput) {
    const rows = await this.tx.issueEvent.findMany({
      where: {
        issueId: input.id,
        revision: input.cursor ? { lt: input.cursor } : undefined,
      },
      orderBy: { revision: 'desc' },
      take: input.limit + 1,
    });
    const events = rows.slice(0, input.limit).map((row) => ({
      ...row,
      changes: row.changes as IssueEvent['changes'],
    }));
    return {
      events,
      nextCursor:
        rows.length > input.limit ? events[events.length - 1]!.revision : null,
    };
  }

  private async labels(
    roomId: string,
    issueId: string,
    labels: CreateIssueInput['fields']['labels']
  ): Promise<Issue['labels']> {
    const seen = new Set<string>();
    const data = labels.map((label) => {
      const normalizedName = label.name.trim().normalize('NFKC').toLowerCase();
      if (!normalizedName || seen.has(normalizedName))
        throw issueError('INVALID_LABEL');
      seen.add(normalizedName);
      return {
        roomId,
        normalizedName,
        name: label.name.trim(),
        color: label.color.toLowerCase(),
      };
    });
    if (!data.length) return [];
    // A label keeps its first color: a client may not know a name the channel already has.
    await this.tx.issueLabel.createMany({ data, skipDuplicates: true });
    const rows = await this.tx.issueLabel.findMany({
      where: { roomId, normalizedName: { in: [...seen] } },
      orderBy: { id: 'asc' },
    });
    await this.tx.issueLabelLink.createMany({
      data: rows.map((row) => ({ roomId, issueId, labelId: row.id })),
    });
    return rows.map(({ id, name, color }) => ({ id, name, color }));
  }

  private async card(issue: Issue) {
    const assignee = issue.assigneeId
      ? await this.tx.user.findUnique({
          where: { id: issue.assigneeId },
          select: { name: true },
        })
      : null;
    return `${issue.key} ${issue.title}\nStatus: ${issue.status}\nAssignee: ${assignee?.name ?? 'Unassigned'}`;
  }

  private async rank(
    scope: IssueScope,
    roomId: string,
    status: Issue['status'],
    position: NonNullable<UpdateIssueInput['patch']['position']>,
    movingId?: string
  ): Promise<number> {
    const where: Prisma.IssueWhereInput = {
      organizationId: scope.organizationId,
      roomId,
      status,
      deletedAt: null,
      id: movingId ? { not: movingId } : undefined,
    };
    const select = { rank: true, createdAt: true, id: true } as const;
    for (let attempt = 0; attempt < 2; attempt++) {
      let lower: number | null = null;
      let upper: number | null;
      if ('top' in position) {
        const first = await this.tx.issue.findFirst({
          where,
          orderBy: issueOrder,
          select,
        });
        upper = first?.rank ?? null;
      } else {
        const before = 'beforeId' in position;
        const anchorId = before ? position.beforeId : position.afterId;
        const anchor = await this.tx.issue.findFirst({
          where: { AND: [where, { id: anchorId }] },
          select,
        });
        if (!anchor) throw issueError('INVALID_POSITION');
        const neighbor = await this.tx.issue.findFirst({
          where: {
            AND: [where, issueSide(anchor, before ? 'before' : 'after')],
          },
          orderBy: before
            ? [{ rank: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }]
            : issueOrder,
          select,
        });
        lower = before ? (neighbor?.rank ?? null) : anchor.rank;
        upper = before ? anchor.rank : (neighbor?.rank ?? null);
      }
      const rank = rankBetween(lower, upper);
      if (rank !== null) return rank;
      await this.tx.$executeRaw`
        WITH ordered AS (
          SELECT "id", row_number() OVER (ORDER BY "rank", "createdAt" DESC, "id" DESC) * 1024.0 AS rank
          FROM "Issue"
          WHERE "organizationId" = ${scope.organizationId}
            AND "channelId" = ${roomId} AND "status" = ${status}::"IssueStatus"
            AND "deletedAt" IS NULL
            AND (${movingId ?? null}::text IS NULL OR "id" <> ${movingId ?? null})
        )
        UPDATE "Issue" SET "rank" = ordered.rank FROM ordered WHERE "Issue"."id" = ordered."id"
      `;
    }
    throw new Error('Could not allocate an issue rank after rebalancing.');
  }

  async create(
    scope: IssueScope,
    input: CreateIssueInput,
    requestHash: string,
    changes: IssueChanges
  ) {
    const rank = await this.rank(scope, input.roomId, input.fields.status, {
      top: true,
    });
    changes.rank = { before: null, after: rank };
    const room = await this.tx.room.update({
      where: { id: input.roomId },
      data: { issueCounter: { increment: 1 } },
      select: { issueCounter: true, issuePrefix: true },
    });
    const { labels, ...fields } = input.fields;
    const row = await this.tx.issue.create({
      data: {
        ...fields,
        rank,
        dueDate: date(fields.dueDate),
        number: room.issueCounter,
        organizationId: scope.organizationId,
        roomId: input.roomId,
        creatorId: scope.userId,
        requestKey: input.requestKey,
        requestHash,
        sourceMessageId: input.sourceMessageId,
        events: {
          create: {
            revision: 1,
            actorId: scope.userId,
            changes: asJson(changes),
          },
        },
      },
    });
    await this.labels(row.roomId, row.id, labels);
    const root = await this.tx.message.create({
      data: {
        roomId: row.roomId,
        authorId: scope.userId,
        clientId: `issue:${row.id}`,
        issueId: row.id,
        body: '',
        mentionedUserIds: [],
      },
    });
    const issue = toIssue(
      await this.tx.issue.findUniqueOrThrow({ where: { id: row.id }, include })
    );
    await this.tx.message.update({
      where: { id: root.id },
      data: { body: await this.card(issue) },
    });
    await this.tx.room.update({
      where: { id: row.roomId },
      data: { lastMessageAt: root.createdAt },
    });
    await markForSearch(this.tx, row.roomId, [
      { kind: 'message', targetId: root.id },
    ]);
    return issue;
  }

  async update(
    scope: IssueScope,
    input: UpdateIssueInput,
    changes: IssueChanges,
    issue: Issue
  ) {
    const { labels, dueDate, position, ...patch } = input.patch;
    const status = patch.status ?? issue.status;
    const rank =
      position || status !== issue.status
        ? await this.rank(
            scope,
            issue.roomId,
            status,
            position ?? { top: true },
            issue.id
          )
        : undefined;
    if (rank !== undefined) changes.rank = { before: issue.rank, after: rank };
    const now = new Date();
    const sets: Prisma.Sql[] = [
      Prisma.sql`"revision" = "revision" + 1`,
      Prisma.sql`"updatedAt" = ${now}`,
    ];
    if (patch.title !== undefined)
      sets.push(Prisma.sql`"title" = ${patch.title}`);
    if (patch.description !== undefined)
      sets.push(Prisma.sql`"description" = ${patch.description}`);
    if (patch.status !== undefined)
      sets.push(Prisma.sql`"status" = ${patch.status}::"IssueStatus"`);
    if (rank !== undefined) sets.push(Prisma.sql`"rank" = ${rank}`);
    if (patch.priority !== undefined)
      sets.push(Prisma.sql`"priority" = ${patch.priority}::"IssuePriority"`);
    if (patch.assigneeId !== undefined)
      sets.push(Prisma.sql`"assigneeId" = ${patch.assigneeId}`);
    if (dueDate !== undefined)
      sets.push(Prisma.sql`"dueDate" = ${dueDate}::date`);

    type UpdatedIssueRow = {
      id: string;
      roomId: string;
      number: number;
      issuePrefix: string;
      creatorId: string;
      rootId: string;
      sourceMessageId: string | null;
      title: string;
      description: string;
      status: Issue['status'];
      rank: number;
      priority: Issue['priority'];
      assigneeId: string | null;
      dueDate: Date | null;
      revision: number;
      createdAt: Date;
      updatedAt: Date;
      labels: Issue['labels'];
    };

    const rows = await this.tx.$queryRaw<UpdatedIssueRow[]>`
      WITH updated AS (
        UPDATE "Issue"
        SET ${Prisma.join(sets, ', ')}
        WHERE "id" = ${input.id}
          AND "organizationId" = ${scope.organizationId}
          AND "revision" = ${input.expectedRevision}
          AND "deletedAt" IS NULL
        RETURNING
          "id",
          "channelId" AS "roomId",
          "number",
          "creatorId",
          "sourceMessageId",
          "title",
          "description",
          "status",
          "rank",
          "priority",
          "assigneeId",
          "dueDate",
          "revision",
          "createdAt",
          "updatedAt"
      ),
      meta AS (
        SELECT
          u.*,
          c."issuePrefix",
          m."id" AS "rootId",
          assignee."name" AS "assigneeName"
        FROM updated u
        JOIN "Channel" c ON c."id" = u."roomId" AND c."issuePrefix" IS NOT NULL
        JOIN "Message" m ON m."issueId" = u."id"
        LEFT JOIN "User" assignee ON assignee."id" = u."assigneeId"
      ),
      event_ins AS (
        INSERT INTO "IssueEvent" ("issueId", "revision", "actorId", "changes", "createdAt")
        SELECT m."id", m."revision", ${scope.userId}, ${JSON.stringify(asJson(changes))}::jsonb, ${now}
        FROM meta m
      ),
      card_upd AS (
        UPDATE "Message"
        SET
          "body" = m."issuePrefix" || '-' || m."number"::text || ' ' || m."title"
            || E'\nStatus: ' || m."status"::text
            || E'\nAssignee: ' || COALESCE(m."assigneeName", 'Unassigned'),
          "updatedAt" = ${now}
        FROM meta m
        WHERE "Message"."id" = m."rootId"
      ),
      search_upd AS (
        INSERT INTO "SearchSync" ("kind", "targetId", "organizationId", "dueAt", "attempts")
        SELECT 'MESSAGE'::"SearchSyncKind", m."rootId", ${scope.organizationId}, now(), 0
        FROM meta m
        ON CONFLICT ("kind", "targetId")
        DO UPDATE SET "dueAt" = now(), "attempts" = 0, "lastError" = NULL
      )
      SELECT
        m."id",
        m."roomId",
        m."number",
        m."issuePrefix",
        m."creatorId",
        m."rootId",
        m."sourceMessageId",
        m."title",
        m."description",
        m."status",
        m."rank",
        m."priority",
        m."assigneeId",
        m."dueDate",
        m."revision",
        m."createdAt",
        m."updatedAt",
        COALESCE(
          (
            SELECT jsonb_agg(
              jsonb_build_object('id', l."id", 'name', l."name", 'color', l."color")
              ORDER BY ll."labelId" ASC
            )
            FROM "IssueLabelLink" ll
            JOIN "IssueLabel" l ON l."id" = ll."labelId"
            WHERE ll."issueId" = m."id"
          ),
          '[]'::jsonb
        ) AS "labels"
      FROM meta m
    `;
    const row = rows[0];
    if (!row) throw issueError('NOT_FOUND');

    let nextLabels = row.labels;
    if (labels) {
      await this.tx.issueLabelLink.deleteMany({ where: { issueId: input.id } });
      nextLabels = await this.labels(row.roomId, input.id, labels);
    }

    return {
      id: row.id,
      roomId: row.roomId,
      number: row.number,
      key: `${row.issuePrefix}-${row.number}`,
      creatorId: row.creatorId,
      rootId: row.rootId,
      sourceMessageId: row.sourceMessageId,
      title: row.title,
      description: row.description,
      status: row.status,
      rank: row.rank,
      priority: row.priority,
      assigneeId: row.assigneeId,
      dueDate: row.dueDate
        ? new Date(row.dueDate).toISOString().slice(0, 10)
        : null,
      labels: nextLabels,
      revision: row.revision,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  async delete(scope: IssueScope, issue: Issue, changes: IssueChanges) {
    const now = new Date();
    const { count } = await this.tx.issue.updateMany({
      where: {
        id: issue.id,
        organizationId: scope.organizationId,
        revision: issue.revision,
        deletedAt: null,
      },
      data: {
        deletedAt: now,
        sourceMessageId: null,
        revision: { increment: 1 },
      },
    });
    if (!count) throw issueError('NOT_FOUND');
    await this.tx.issueEvent.create({
      data: {
        issueId: issue.id,
        revision: issue.revision + 1,
        actorId: scope.userId,
        changes: asJson(changes),
      },
    });
    await softDeleteMessages(this.tx, issue.roomId, issue.rootId, 'thread');
  }
}

@Injectable()
export class PrismaIssuesRepository implements IssuesRepository {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  async transaction<T>(
    work: (session: IssuesSession) => Promise<T>
  ): Promise<T> {
    return this.db.$transaction((tx) => work(new PrismaIssuesSession(tx)), {
      timeout: 15000,
    });
  }
}
