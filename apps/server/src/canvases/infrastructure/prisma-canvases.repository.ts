import {
  CanvasCoverPresetSchema,
  type CanvasRole,
  type CanvasScope,
  type ChannelAudience,
  type PolicyChannel,
  type Room,
} from '@conduit/contract';
import {
  type CanvasRole as CanvasRoleRow,
  type ChannelAudience as ChannelAudienceRow,
  Prisma,
  type RoomKind,
} from '@generated/prisma/client';
import { Inject, Injectable } from '@nestjs/common';
import { mergeUpdates } from 'yjs';

import { canvasError } from '@/canvases/domain/canvas-errors';
import type {
  CanvasAwarenessKey,
  CanvasAwarenessState,
  CanvasesRepository,
  CanvasMeta,
  CanvasPatch,
  CanvasScopeOf,
  CanvasSeed,
  CanvasSnapshot,
  CanvasYjsBatch,
  CanvasYjsImportClaim,
  CanvasYjsImportResult,
  StoredCanvas,
  StoredCanvasDocument,
} from '@/canvases/domain/canvases.repository';
import { PrismaService } from '@/infrastructure/database/prisma.service';
import {
  membershipSelect,
  toMembership,
} from '@/rooms/infrastructure/prisma-rooms.repository';

const toRole = (role: CanvasRoleRow): CanvasRole =>
  role === 'EDITOR' ? 'editor' : 'viewer';
const fromRole = (role: CanvasRole): CanvasRoleRow =>
  role === 'editor' ? 'EDITOR' : 'VIEWER';

const YJS_COMPACTION_BATCH_ROWS = 500;
const YJS_COMPACTION_BATCH_BYTES = 1024 * 1024;
const YJS_COMPACTION_TIMEOUT_MS = 10_000;
const YJS_RETENTION_MS = 5 * 60_000;
const YJS_PRUNE_UNARMED = new Date(0);
const YJS_CANVAS_MAX_BYTES = 2_900_000;
const AWARENESS_RETENTION_MS = 60_000;
const AWARENESS_TABS_PER_USER = 8;

type YjsCompactionCandidate = {
  yjsWatermark: bigint;
  yjsUnfoldedBytes: number;
  yjsPruneThrough: bigint;
  yjsPruneAfter: Date | null;
  pruneDue: boolean;
  shouldFold: boolean;
};

function canvasSelect(scope: CanvasScopeOf) {
  return {
    id: true,
    organizationId: true,
    roomId: true,
    title: true,
    icon: true,
    coverPreset: true,
    createdById: true,
    createdAt: true,
    updatedAt: true,
    updatedBy: { select: { name: true } },
    members: { where: { userId: scope.userId }, select: { role: true } },
  } satisfies Prisma.CanvasSelect;
}

function select(scope: CanvasScopeOf) {
  return {
    ...canvasSelect(scope),
    room: { select: { name: true, kind: true } },
  } satisfies Prisma.CanvasSelect;
}

function metaSelect(scope: CanvasScopeOf) {
  return {
    ...canvasSelect(scope),
    room: {
      select: {
        name: true,
        kind: true,
        organizationId: true,
        visibility: true,
        postAudience: true,
        replyAudience: true,
        mentionEveryoneAudience: true,
        defaultForOrganizationId: true,
        archivedAt: true,
        members: {
          where: { userId: scope.userId },
          select: membershipSelect,
        },
      },
    },
  } satisfies Prisma.CanvasSelect;
}

function documentSelect(scope: CanvasScopeOf) {
  return {
    ...metaSelect(scope),
    snapshotJson: true,
    markdown: true,
  } satisfies Prisma.CanvasSelect;
}

type CanvasRow = Prisma.CanvasGetPayload<{
  select: ReturnType<typeof select>;
}>;
type CanvasMetaRow = Prisma.CanvasGetPayload<{
  select: ReturnType<typeof metaSelect>;
}>;
type RoomPolicyRow = Omit<
  NonNullable<CanvasMetaRow['room']>,
  'name' | 'organizationId'
>;
type RoomMemberRow = RoomPolicyRow['members'][number];
type AppendAccessRow = Pick<CanvasMetaRow, 'createdById' | 'roomId'> & {
  shareRole: CanvasRoleRow | null;
  roomMemberRole: RoomMemberRow['role'] | null;
} & Omit<RoomMemberRow, 'role'> &
  ({ kind: null } | Omit<RoomPolicyRow, 'members'>);
type CanvasDocumentRow = Prisma.CanvasGetPayload<{
  select: ReturnType<typeof documentSelect>;
}>;

const toRoomKind = (kind: RoomKind): Room['kind'] =>
  kind === 'DM' ? 'dm' : 'channel';

function toCanvas(row: CanvasRow): StoredCanvas {
  const share = row.members[0];
  return {
    id: row.id,
    organizationId: row.organizationId,
    roomId: row.roomId,
    roomKind: row.room ? toRoomKind(row.room.kind) : null,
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
    viewerRole: share ? toRole(share.role) : null,
  };
}

const toAudience = (audience: ChannelAudienceRow): ChannelAudience =>
  audience === 'MANAGERS' ? 'managers' : 'everyone';

function toRoomPolicy(room: RoomPolicyRow): PolicyChannel {
  const member = room.members[0];
  return {
    kind: toRoomKind(room.kind),
    visibility: room.visibility === 'PRIVATE' ? 'private' : 'public',
    permissions: {
      post: toAudience(room.postAudience),
      reply: toAudience(room.replyAudience),
      mentionEveryone: toAudience(room.mentionEveryoneAudience),
    },
    isDefault: room.defaultForOrganizationId !== null,
    archivedAt: room.archivedAt,
    membership: member ? toMembership(member) : null,
  };
}

function toMeta(row: CanvasMetaRow): CanvasMeta {
  const room =
    row.room?.organizationId === row.organizationId ? row.room : null;
  return {
    ...toCanvas({ ...row, room }),
    roomPolicy: room && toRoomPolicy(room),
  };
}

function toDocument(row: CanvasDocumentRow): StoredCanvasDocument {
  return {
    ...toMeta(row),
    snapshotJson: row.snapshotJson as Record<string, unknown> | null,
    markdown: row.markdown,
  };
}

function stillInWorkspace(scope: CanvasScopeOf) {
  return {
    user: { members: { some: { organizationId: scope.organizationId } } },
  } satisfies Prisma.CanvasMemberWhereInput;
}

type Tx = Prisma.TransactionClient;

const seedData = (seed: CanvasSeed) => ({
  ...seed,
  snapshotJson: seed.snapshotJson as Prisma.InputJsonValue | undefined,
  yjsImportedAt: new Date(),
});

/** Canvas and canvas-member rows. Returns contract types, so no Prisma row leaves this file. */
@Injectable()
export class PrismaCanvasesRepository implements CanvasesRepository {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  async findMeta(scope: CanvasScopeOf, canvasId: string) {
    const row = await this.db.canvas.findFirst({
      where: {
        id: canvasId,
        organizationId: scope.organizationId,
        deletedAt: null,
      },
      select: {
        ...metaSelect(scope),
        yjsImportedAt: true,
        yjsImportStartedAt: true,
      },
    });
    return (
      row && {
        ...toMeta(row),
        yjsImportedAt: row.yjsImportedAt,
        yjsImportStartedAt: row.yjsImportStartedAt,
      }
    );
  }

  async findDocument(scope: CanvasScopeOf, canvasId: string) {
    const row = await this.db.canvas.findFirst({
      where: {
        id: canvasId,
        organizationId: scope.organizationId,
        deletedAt: null,
      },
      select: documentSelect(scope),
    });
    return row && toDocument(row);
  }

  async findYjsCheckpoint(scope: CanvasScopeOf, canvasId: string) {
    const row = await this.db.canvas.findFirst({
      where: {
        id: canvasId,
        organizationId: scope.organizationId,
        deletedAt: null,
      },
      select: {
        ...metaSelect(scope),
        yjsState: true,
        yjsWatermark: true,
        yjsImportedAt: true,
        yjsImportStartedAt: true,
      },
    });
    return (
      row && {
        ...toMeta(row),
        yjsState: row.yjsState,
        yjsWatermark: row.yjsWatermark,
        yjsImportedAt: row.yjsImportedAt,
        yjsImportStartedAt: row.yjsImportStartedAt,
      }
    );
  }

  async claimYjsImport(canvasId: string): Promise<CanvasYjsImportClaim | null> {
    const [claim] = await this.db.$queryRaw<
      { startedAt: Date; yjsImportedAt: Date | null }[]
    >`
      UPDATE "Canvas"
      SET "yjsImportStartedAt" = (statement_timestamp() AT TIME ZONE 'UTC')
      WHERE "id" = ${canvasId} AND "deletedAt" IS NULL
        AND ("yjsImportedAt" IS NULL OR "yjsImportStartedAt" IS NOT NULL)
        AND ("yjsImportStartedAt" IS NULL
          OR "yjsImportStartedAt" < (statement_timestamp() AT TIME ZONE 'UTC') - interval '30 seconds')
      RETURNING "yjsImportStartedAt" AS "startedAt", "yjsImportedAt"
    `;
    if (!claim) return null;
    return {
      startedAt: claim.startedAt,
      phase: claim.yjsImportedAt === null ? 'export' : 'fence',
    };
  }

  async storeYjsImport(
    canvasId: string,
    startedAt: Date,
    update: Uint8Array<ArrayBuffer> | null
  ): Promise<CanvasYjsImportResult> {
    const claim = Prisma.sql`
      "id" = ${canvasId} AND "deletedAt" IS NULL
      AND "yjsImportStartedAt" = ${startedAt} AND "yjsImportedAt" IS NULL
    `;
    const hasUpdate = update !== null;
    for (;;) {
      const [canvas] = await this.db.$queryRaw<
        {
          yjsState: Uint8Array<ArrayBuffer> | null;
          yjsWatermark: bigint;
          yjsUnfoldedBytes: number;
          wasSeeded: boolean;
        }[]
      >`
        SELECT CASE WHEN ${hasUpdate} THEN "yjsState" END AS "yjsState",
          "yjsWatermark", "yjsUnfoldedBytes", "seededAt" IS NOT NULL AS "wasSeeded"
        FROM "Canvas" WHERE ${claim}
      `;
      if (!canvas) return 'importing';
      const state =
        update && canvas.yjsState
          ? mergeUpdates([canvas.yjsState, update])
          : update;
      const stateBytes = state?.byteLength ?? 0;
      if (
        hasUpdate &&
        stateBytes + canvas.yjsUnfoldedBytes > YJS_CANVAS_MAX_BYTES
      ) {
        throw canvasError('CANVAS_YJS_SIZE_LIMIT');
      }

      const written = await this.db.$executeRaw`
        WITH locked AS MATERIALIZED (
          SELECT pg_advisory_xact_lock(hashtextextended(${`canvas-yjs:${canvasId}`}, 0))
        )
        UPDATE "Canvas"
        SET "yjsState" = CASE WHEN ${hasUpdate} THEN ${state} ELSE "yjsState" END,
            "yjsImportedAt" = (statement_timestamp() AT TIME ZONE 'UTC'),
            "yjsImportStartedAt" = CASE WHEN ${hasUpdate} THEN "yjsImportStartedAt" END,
            "seededAt" = CASE WHEN ${hasUpdate}
              THEN COALESCE("seededAt", statement_timestamp() AT TIME ZONE 'UTC') END
        FROM locked
        WHERE ${claim} AND "yjsWatermark" = ${canvas.yjsWatermark}
          AND (${hasUpdate} OR ("seededAt" IS NOT NULL) = ${canvas.wasSeeded})
          AND (NOT ${hasUpdate} OR ${stateBytes} + "yjsUnfoldedBytes" <= ${YJS_CANVAS_MAX_BYTES})
      `;
      if (!written) continue;
      if (hasUpdate) return 'imported';
      return canvas.wasSeeded ? 'reseeded' : 'empty';
    }
  }

  async finishYjsImport(canvasId: string, startedAt: Date) {
    const finished = await this.db.$executeRaw`
      UPDATE "Canvas" SET "yjsImportStartedAt" = NULL
      WHERE "id" = ${canvasId} AND "yjsImportStartedAt" = ${startedAt}
        AND "yjsImportedAt" IS NOT NULL
    `;
    return finished > 0;
  }

  async readImportedYjsUpdates(canvasId: string) {
    const rows = await this.db.$queryRaw<
      { update: Uint8Array<ArrayBuffer> | null }[]
    >`
      WITH canvas AS (
        SELECT "id", "yjsState", "yjsWatermark" FROM "Canvas"
        WHERE "id" = ${canvasId} AND "deletedAt" IS NULL
          AND "yjsImportedAt" IS NOT NULL AND "yjsImportStartedAt" IS NULL
      )
      SELECT "yjsWatermark" AS "id", "yjsState" AS "update" FROM canvas
      UNION ALL
      SELECT updates."id", updates."update"
      FROM canvas JOIN "CanvasYjsUpdate" AS updates ON updates."canvasId" = canvas."id"
        AND updates."id" > canvas."yjsWatermark"
      ORDER BY "id"
    `;
    return rows.length > 0
      ? rows.flatMap(({ update }) => (update ? [update] : []))
      : null;
  }

  async findAppendAccess(scope: CanvasScopeOf, canvasId: string) {
    const [row] = await this.db.$queryRaw<AppendAccessRow[]>`
      SELECT canvas."createdById", canvas."channelId" AS "roomId",
        share."role" AS "shareRole", room."kind", room."visibility", room."postAudience",
        room."replyAudience", room."mentionEveryoneAudience", room."defaultForOrganizationId",
        room."archivedAt", room_member."role" AS "roomMemberRole", room_member."starredAt",
        room_member."sectionId", room_member."notify", room_member."mutedAt", room_member."closedAt"
      FROM "Canvas" AS canvas
      LEFT JOIN "CanvasMember" AS share
        ON share."canvasId" = canvas."id" AND share."userId" = ${scope.userId}
      LEFT JOIN "Channel" AS room
        ON room."id" = canvas."channelId" AND room."organizationId" = canvas."organizationId"
      LEFT JOIN "ChannelMember" AS room_member
        ON room_member."channelId" = room."id" AND room_member."userId" = ${scope.userId}
      WHERE canvas."id" = ${canvasId} AND canvas."organizationId" = ${scope.organizationId}
        AND canvas."deletedAt" IS NULL
    `;
    if (!row) return null;
    const {
      createdById,
      roomId,
      shareRole,
      roomMemberRole,
      starredAt,
      sectionId,
      notify,
      mutedAt,
      closedAt,
    } = row;
    return {
      createdById,
      roomId,
      viewerRole: shareRole ? toRole(shareRole) : null,
      roomPolicy:
        row.kind === null
          ? null
          : toRoomPolicy({
              ...row,
              members: roomMemberRole
                ? [
                    {
                      role: roomMemberRole,
                      starredAt,
                      sectionId,
                      notify,
                      mutedAt,
                      closedAt,
                    },
                  ]
                : [],
            }),
    };
  }

  async appendYjs({
    canvasId,
    clientId,
    batchId,
    update,
    seed,
  }: CanvasYjsBatch) {
    await this.db.$transaction(async (tx) => {
      const inserted = await tx.$executeRaw`
        INSERT INTO "CanvasYjsUpdate" ("canvasId", "clientId", "batchId", "update")
        SELECT ${canvasId}, ${clientId}, ${batchId}, ${update}
        FROM (SELECT pg_advisory_xact_lock_shared(hashtextextended(${`canvas-yjs:${canvasId}`}, 0))) AS locked
        ON CONFLICT ("canvasId", "batchId") DO NOTHING
      `;
      if (!inserted) return;
      if (seed) {
        const seeded = await tx.$executeRaw`
          UPDATE "Canvas" SET "seededAt" = (statement_timestamp() AT TIME ZONE 'UTC')
          WHERE "id" = ${canvasId} AND "seededAt" IS NULL
        `;
        if (!seeded) throw canvasError('already_seeded');
      }
      const reserved = await tx.$executeRaw`
        UPDATE "Canvas"
        SET "yjsUnfoldedBytes" = "yjsUnfoldedBytes" + ${update.byteLength}
        WHERE "id" = ${canvasId}
          AND COALESCE(octet_length("yjsState"), 0) + "yjsUnfoldedBytes" + ${update.byteLength}
            <= ${YJS_CANVAS_MAX_BYTES}
      `;
      if (!reserved) throw canvasError('CANVAS_YJS_SIZE_LIMIT');
    });
  }

  private async pruneCanvasYjs(
    tx: Prisma.TransactionClient,
    canvasId: string,
    checkpoint: YjsCompactionCandidate
  ) {
    const deleted = await tx.$executeRaw`
      DELETE FROM "CanvasYjsUpdate"
      WHERE "canvasId" = ${canvasId} AND "id" IN (
        SELECT "id" FROM "CanvasYjsUpdate"
        WHERE "canvasId" = ${canvasId} AND "id" <= ${checkpoint.yjsPruneThrough}
        ORDER BY "id" LIMIT ${YJS_COMPACTION_BATCH_ROWS}
      )
    `;
    if (deleted === YJS_COMPACTION_BATCH_ROWS) return;

    await tx.$executeRaw`
      UPDATE "Canvas"
      SET "yjsPruneAfter" = CASE
            WHEN "yjsWatermark" > "yjsPruneThrough" THEN ${YJS_PRUNE_UNARMED}::timestamp
          END
      WHERE "id" = ${canvasId}
    `;
  }

  async sweepYjsPrunes() {
    const [canvas] = await this.db.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Canvas"
      WHERE "yjsPruneAfter" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
      ORDER BY "yjsPruneAfter"
      LIMIT 1
    `;
    if (canvas) await this.compactCanvasYjs(canvas.id);
  }

  async compactCanvasYjs(canvasId: string, { atSizeLimit = false } = {}) {
    const olderThan = new Date(Date.now() - YJS_RETENTION_MS);
    const unfolded = Prisma.sql`
      FROM "CanvasYjsUpdate"
      WHERE "canvasId" = ${canvasId} AND "id" > canvas."yjsWatermark"
      ORDER BY "id"
    `;
    const readiness = Prisma.sql`
      SELECT "yjsWatermark", "yjsUnfoldedBytes", "yjsPruneThrough", "yjsPruneAfter",
        COALESCE("yjsPruneAfter" <= (clock_timestamp() AT TIME ZONE 'UTC'), false) AS "pruneDue",
        COALESCE((SELECT "createdAt" ${unfolded} LIMIT 1) < ${olderThan}, false)
          AND (${atSizeLimit} OR "yjsUnfoldedBytes" >= ${YJS_COMPACTION_BATCH_BYTES}
            OR EXISTS (SELECT 1 ${unfolded} LIMIT 1 OFFSET ${YJS_COMPACTION_BATCH_ROWS}))
          AS "shouldFold"
      FROM "Canvas" AS canvas WHERE "id" = ${canvasId}
    `;
    const [candidate] =
      await this.db.$queryRaw<YjsCompactionCandidate[]>(readiness);
    if (!candidate || !(candidate.shouldFold || candidate.pruneDue)) return;

    const armPrune = await this.db.$transaction(
      async (tx) => {
        const [lock] = await tx.$queryRaw<{ acquired: boolean }[]>`
          SELECT pg_try_advisory_xact_lock(hashtextextended(${`canvas-yjs:${canvasId}`}, 0)) AS acquired
        `;
        if (!lock?.acquired) return false;

        const [checkpoint] =
          await tx.$queryRaw<YjsCompactionCandidate[]>(readiness);
        if (!checkpoint) return false;
        if (
          checkpoint.pruneDue &&
          checkpoint.yjsPruneAfter?.getTime() !== YJS_PRUNE_UNARMED.getTime()
        ) {
          await this.pruneCanvasYjs(tx, canvasId, checkpoint);
        }
        if (!checkpoint.shouldFold) return checkpoint.pruneDue;

        const rows = await tx.$queryRaw<
          { id: bigint; update: Uint8Array<ArrayBuffer> }[]
        >`
          WITH candidates AS (
            SELECT "id", "createdAt", octet_length("update") AS "size"
            FROM "CanvasYjsUpdate"
            WHERE "canvasId" = ${canvasId} AND "id" > ${checkpoint.yjsWatermark}
            ORDER BY "id" LIMIT ${YJS_COMPACTION_BATCH_ROWS}
          ), prefix AS (
            SELECT "id",
              sum("size") OVER (ORDER BY "id") AS "bytes",
              max("createdAt") OVER (ORDER BY "id") AS "newest"
            FROM candidates
          )
          SELECT updates."id", updates."update"
          FROM prefix JOIN "CanvasYjsUpdate" AS updates USING ("id")
          WHERE prefix."bytes" <= ${YJS_COMPACTION_BATCH_BYTES} AND prefix."newest" < ${olderThan}
          ORDER BY updates."id"
        `;
        const last = rows.at(-1);
        if (!last) return checkpoint.pruneDue;

        const { yjsState } = await tx.canvas.findUniqueOrThrow({
          where: { id: canvasId },
          select: { yjsState: true },
        });
        const foldedBytes = rows.reduce(
          (total, row) => total + row.update.byteLength,
          0
        );
        const unfoldedBytes = checkpoint.yjsUnfoldedBytes - foldedBytes;
        const updates = rows.map((row) => row.update);
        if (yjsState) updates.unshift(yjsState);
        const state = mergeUpdates(updates);
        if (state.byteLength + unfoldedBytes > YJS_CANVAS_MAX_BYTES) {
          return checkpoint.pruneDue;
        }

        await tx.$executeRaw`
          UPDATE "Canvas"
          SET "yjsState" = ${state}, "yjsWatermark" = ${last.id},
              "yjsPruneAfter" = COALESCE("yjsPruneAfter", ${YJS_PRUNE_UNARMED}),
              "yjsUnfoldedBytes" = ${unfoldedBytes}, "yjsCompactions" = "yjsCompactions" + 1
          WHERE "id" = ${canvasId}
        `;
        return checkpoint.pruneDue || !checkpoint.yjsPruneAfter;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        timeout: YJS_COMPACTION_TIMEOUT_MS,
      }
    );

    if (!armPrune) return;
    // A fold must commit before its retention clock starts. The marker lets a sweep retry this write.
    await this.db.$executeRaw`
      UPDATE "Canvas"
      SET "yjsPruneThrough" = "yjsWatermark",
          "yjsPruneAfter" = (clock_timestamp() AT TIME ZONE 'UTC') + ${YJS_RETENTION_MS} * interval '1 millisecond'
      WHERE "id" = ${canvasId} AND "yjsPruneAfter" = ${YJS_PRUNE_UNARMED}
    `;
  }

  async setAwareness({
    canvasId,
    clientId,
    userId,
    canWrite,
    update,
  }: CanvasAwarenessState) {
    await this.db.$transaction(async (tx) => {
      const lockKey = JSON.stringify(['canvas-awareness', canvasId, userId]);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
      const now = new Date();
      const stale = new Date(now.getTime() - AWARENESS_RETENTION_MS);
      await tx.canvasAwareness.deleteMany({
        where: { canvasId, seenAt: { lt: stale } },
      });
      const written = await tx.$executeRaw`
        INSERT INTO "CanvasAwareness" ("canvasId", "clientId", "userId", "canWrite", "update", "seenAt")
        SELECT ${canvasId}, ${clientId}, ${userId}, ${canWrite}, ${update}, ${now}
        WHERE EXISTS (
          SELECT 1 FROM "CanvasAwareness" WHERE "canvasId" = ${canvasId} AND "clientId" = ${clientId}
        ) OR (
          SELECT count(*) FROM "CanvasAwareness" WHERE "canvasId" = ${canvasId} AND "userId" = ${userId}
        ) < ${AWARENESS_TABS_PER_USER}
        ON CONFLICT ("canvasId", "clientId") DO UPDATE
        SET "userId" = EXCLUDED."userId", "canWrite" = EXCLUDED."canWrite",
            "update" = EXCLUDED."update", "seenAt" = EXCLUDED."seenAt"
        WHERE "CanvasAwareness"."userId" = EXCLUDED."userId"
      `;
      if (!written) {
        const row = await tx.canvasAwareness.findUnique({
          where: { canvasId_clientId: { canvasId, clientId } },
          select: { userId: true },
        });
        throw canvasError(row ? 'FORBIDDEN' : 'CANVAS_AWARENESS_LIMIT');
      }
    });
  }

  async clearAwareness(key: CanvasAwarenessKey) {
    await this.db.canvasAwareness.deleteMany({ where: key });
  }

  async findForLink(scope: CanvasScopeOf, canvasId: string) {
    const row = await this.db.canvas.findFirst({
      where: { id: canvasId, organizationId: scope.organizationId },
      select: { ...metaSelect(scope), markdown: true, deletedAt: true },
    });
    return (
      row && {
        ...toMeta(row),
        markdown: row.markdown,
        deletedAt: row.deletedAt,
      }
    );
  }

  async listInChannel(scope: CanvasScopeOf, roomId: string) {
    const rows = await this.db.canvas.findMany({
      where: { roomId, organizationId: scope.organizationId, deletedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: select(scope),
    });
    return rows.map(toCanvas);
  }

  async createInChannel(
    scope: CanvasScopeOf,
    roomId: string,
    title: string,
    seed: CanvasSeed = {}
  ) {
    const row = await this.db.canvas.create({
      data: {
        ...seedData(seed),
        organizationId: scope.organizationId,
        roomId,
        title,
        createdById: scope.userId,
        updatedById: scope.userId,
      },
      select: documentSelect(scope),
    });
    return toDocument(row);
  }

  async createStandalone(
    scope: CanvasScopeOf,
    title: string,
    seed: CanvasSeed = {}
  ) {
    const row = await this.db.canvas.create({
      data: {
        ...seedData(seed),
        organizationId: scope.organizationId,
        title,
        createdById: scope.userId,
        updatedById: scope.userId,
        members: {
          create: {
            userId: scope.userId,
            role: 'EDITOR',
            addedById: scope.userId,
          },
        },
      },
      select: documentSelect(scope),
    });
    return toDocument(row);
  }

  async list(scope: CanvasScopeOf, canvasScope: CanvasScope) {
    const where = { organizationId: scope.organizationId, deletedAt: null };
    const orderBy = [
      { updatedAt: 'desc' },
      { id: 'desc' },
    ] satisfies Prisma.CanvasOrderByWithRelationInput[];
    // Shortcut: the newest 500 only, add a cursor once a workspace holds more.
    const page = { orderBy, take: 500 };
    const shared = {
      roomId: null,
      members: { some: { userId: scope.userId } },
    } satisfies Prisma.CanvasWhereInput;

    if (canvasScope === 'shared') {
      const rows = await this.db.canvas.findMany({
        ...page,
        where: { ...where, ...shared },
        select: canvasSelect(scope),
      });
      return rows.map((row) => toMeta({ ...row, room: null }));
    }

    const inRooms = {
      room: {
        organizationId: scope.organizationId,
        OR: [
          { kind: 'CHANNEL', visibility: 'PUBLIC' },
          { members: { some: { userId: scope.userId } } },
        ],
      },
    } satisfies Prisma.CanvasWhereInput;
    const rows = await this.db.canvas.findMany({
      ...page,
      where: {
        ...where,
        ...(canvasScope === 'channel' ? inRooms : { OR: [inRooms, shared] }),
      },
      select: metaSelect(scope),
    });
    return rows.map(toMeta);
  }

  async update(scope: CanvasScopeOf, canvasId: string, patch: CanvasPatch) {
    try {
      const row = await this.db.canvas.update({
        where: {
          id: canvasId,
          organizationId: scope.organizationId,
          deletedAt: null,
        },
        data: {
          title: patch.title,
          icon: patch.icon,
          coverPreset: patch.coverPreset,
          snapshotJson: patch.snapshotJson as Prisma.InputJsonValue | undefined,
          markdown: patch.markdown,
          // A save outside `saveSnapshot` makes the stored hash stale.
          contentHash: patch.snapshotJson ? null : undefined,
          updatedById: scope.userId,
        },
        select: documentSelect(scope),
      });
      return toDocument(row);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        return null;
      }
      throw error;
    }
  }

  async claimBootstrap(canvasId: string) {
    const rows = await this.db.$queryRaw<
      { snapshotJson: unknown; initialMarkdown: string | null }[]
    >`
      SELECT "snapshotJson", "initialMarkdown" FROM "Canvas"
      WHERE id = ${canvasId} AND "seededAt" IS NULL AND "deletedAt" IS NULL`;
    const row = rows[0];
    if (!row) return null;
    return {
      snapshotJson:
        row.snapshotJson === null ? null : JSON.stringify(row.snapshotJson),
      initialMarkdown: row.initialMarkdown,
    };
  }

  async saveSnapshot(
    scope: CanvasScopeOf,
    canvasId: string,
    snapshot: CanvasSnapshot
  ) {
    // Lock before comparing hashes so a deduped save returns the concurrent writer's timestamp.
    const [result] = await this.db.$queryRaw<
      { saved: boolean; updatedAt: Date }[]
    >`
      WITH locked AS (
        SELECT id, "contentHash", "updatedAt"
        FROM "Canvas"
        WHERE id = ${canvasId}
          AND "organizationId" = ${scope.organizationId}
          AND "deletedAt" IS NULL
        FOR NO KEY UPDATE
      ), saved AS (
        UPDATE "Canvas" AS canvas
        SET "snapshotJson" = ${JSON.stringify(snapshot.snapshotJson)}::jsonb,
            markdown = ${snapshot.markdown},
            "contentHash" = ${snapshot.contentHash},
            "updatedById" = ${scope.userId},
            "updatedAt" = ${new Date()}
        FROM locked
        WHERE canvas.id = locked.id
          AND locked."contentHash" IS DISTINCT FROM ${snapshot.contentHash}
        RETURNING canvas.id, canvas."updatedAt"
      )
      SELECT saved.id IS NOT NULL AS saved,
             COALESCE(saved."updatedAt", locked."updatedAt") AS "updatedAt"
      FROM locked LEFT JOIN saved USING (id)`;
    if (!result) throw canvasError('NOT_FOUND');
    return result;
  }

  async softDelete(canvasId: string) {
    await this.db.canvas.update({
      where: { id: canvasId },
      data: { deletedAt: new Date() },
    });
  }

  async listMembers(scope: CanvasScopeOf, canvasId: string) {
    const rows = await this.db.canvasMember.findMany({
      where: { canvasId, ...stillInWorkspace(scope) },
      include: { user: { select: { name: true, email: true, image: true } } },
      // EDITOR is declared first in the enum, so editors sort first.
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map((row) => ({
      userId: row.userId,
      name: row.user.name,
      email: row.user.email,
      image: row.user.image,
      role: toRole(row.role),
      addedAt: row.createdAt,
    }));
  }

  /** Runs `write`, then refuses with `LAST_EDITOR` if no current workspace member is left editing. */
  private async keepingAnEditor(
    scope: CanvasScopeOf,
    canvasId: string,
    write: (tx: Tx) => Promise<unknown>
  ) {
    await this.db.$transaction(async (tx) => {
      // Locking the canvas row serializes share changes, so two at once cannot both see another editor.
      await tx.$queryRaw`SELECT id FROM "Canvas" WHERE id = ${canvasId} FOR NO KEY UPDATE`;
      await write(tx);
      const editors = await tx.canvasMember.count({
        where: { canvasId, role: 'EDITOR', ...stillInWorkspace(scope) },
      });
      if (editors === 0) throw canvasError('LAST_EDITOR');
    });
  }

  async share(
    scope: CanvasScopeOf,
    canvasId: string,
    userIds: string[],
    role: CanvasRole
  ) {
    await this.keepingAnEditor(scope, canvasId, async (tx) => {
      await tx.canvasMember.createMany({
        data: userIds.map((userId) => ({
          canvasId,
          userId,
          role: fromRole(role),
          addedById: scope.userId,
        })),
        skipDuplicates: true,
      });
      await tx.canvasMember.updateMany({
        where: { canvasId, userId: { in: userIds } },
        data: { role: fromRole(role) },
      });
    });
  }

  async setMemberRole(
    scope: CanvasScopeOf,
    canvasId: string,
    userId: string,
    role: CanvasRole
  ) {
    await this.keepingAnEditor(scope, canvasId, (tx) =>
      tx.canvasMember.updateMany({
        where: { canvasId, userId },
        data: { role: fromRole(role) },
      })
    );
  }

  async removeMember(scope: CanvasScopeOf, canvasId: string, userId: string) {
    await this.keepingAnEditor(scope, canvasId, (tx) =>
      tx.canvasMember.deleteMany({ where: { canvasId, userId } })
    );
  }

  async findMessages(organizationId: string, messageIds: string[]) {
    const rows = await this.db.message.findMany({
      where: { id: { in: messageIds }, room: { organizationId } },
      select: {
        id: true,
        parentId: true,
        body: true,
        createdAt: true,
        updatedAt: true,
        deletedAt: true,
        room: { select: { id: true, name: true, kind: true } },
        author: { select: { id: true, name: true, image: true } },
      },
    });
    return rows.map(({ deletedAt, room, ...message }) => ({
      deletedAt,
      message: {
        ...message,
        // A DM stores its key in `name`, and shows no name.
        room: {
          id: room.id,
          name: room.kind === 'DM' ? '' : room.name,
          kind: toRoomKind(room.kind),
        },
      },
    }));
  }

  async userNames(userIds: string[]) {
    const users = await this.db.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, name: true },
    });
    return new Map(users.map((user) => [user.id, user.name]));
  }

  async workspaceUserNames(organizationId: string, userIds: string[]) {
    const users = await this.db.user.findMany({
      where: {
        id: { in: userIds },
        members: { some: { organizationId, deactivation: null } },
      },
      select: { id: true, name: true },
    });
    return new Map(users.map((user) => [user.id, user.name]));
  }
}
