import { setTimeout as delay } from 'node:timers/promises';

import {
  type AppendCanvasYjsInput,
  AppendCanvasYjsInputSchema,
  CANVAS_YJS_UPDATE_MAX_BYTES,
  type CanvasRole,
  contract,
  cursorColorOf,
  type OpenCanvasYjsResult,
  type Room,
} from '@conduit/contract';
import type { Prisma } from '@generated/prisma/client';
import { createProcedureClient, implement, os } from '@orpc/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  applyAwarenessUpdate,
  Awareness,
  encodeAwarenessUpdate,
} from 'y-protocols/awareness';
import {
  applyUpdate,
  createRelativePositionFromTypeIndex,
  Doc,
  encodeStateAsUpdate,
} from 'yjs';
import { z } from 'zod';

import type { CanvasCommentsRepository } from '@/canvases/domain/canvas-comments.repository';
import { canvasError } from '@/canvases/domain/canvas-errors';
import type {
  CanvasesRepository,
  CanvasMeta,
  CanvasScopeOf,
  CanvasSeed,
  StoredCanvas,
  StoredCanvasDocument,
  StoredEmbeddedMessage,
} from '@/canvases/domain/canvases.repository';
import { liveblocksRoomId } from '@/canvases/domain/liveblocks.port';
import { PrismaCanvasVersionsRepository } from '@/canvases/infrastructure/prisma-canvas-versions.repository';
import { PrismaCanvasesRepository } from '@/canvases/infrastructure/prisma-canvases.repository';
import { FakeCanvasVersionsRepository } from '@/canvases/testing/fake-canvas-versions.repository';
import { FakeLiveblocksGateway } from '@/canvases/testing/fake-liveblocks.gateway';
import { prisma } from '@/infrastructure/database/prisma.service';
import { arcjet } from '@/infrastructure/security/procedure.middleware';
import { queryFor } from '@/realtime/application/live-streams';
import type { RoomsRepository } from '@/rooms/domain/rooms.repository';
import { PrismaRoomsRepository } from '@/rooms/infrastructure/prisma-rooms.repository';
import type { WorkspaceMembersRepository } from '@/workspaces/domain/workspace-members.repository';
import { PrismaWorkspaceMembersRepository } from '@/workspaces/infrastructure/prisma-workspace-members.repository';

import { CanvasCommentsService } from './canvas-comments.service';
import { CanvasesService, type CanvasViewerScope } from './canvases.service';
import {
  importLiveblocksRoom,
  sweepLiveblocksRoom,
} from './import-liveblocks-room';

vi.hoisted(() => {
  // The prisma singleton reads DATABASE_URL on import; never let tests reach the shared database.
  process.env.DATABASE_URL =
    process.env.TEST_DATABASE_URL ?? 'postgres://unused@localhost/unused';
});

const organizationId = 'org';
const viewerOf = (
  userId: string,
  workspaceRole: CanvasViewerScope['workspaceRole'] = 'member'
): CanvasViewerScope => ({ userId, organizationId, workspaceRole });
const alice = viewerOf('alice');
const bob = viewerOf('bob');
const carol = viewerOf('carol');

function openedCheckpoint(result: OpenCanvasYjsResult) {
  if ('importing' in result) throw new Error('Canvas import is still running.');
  return result;
}

function gate() {
  let open = () => {};
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

function textUpdates(count: number) {
  const doc = new Doc();
  const text = doc.getText();
  const updates: Uint8Array<ArrayBuffer>[] = [];
  doc.on('update', (update) => updates.push(Uint8Array.from(update)));
  for (let index = 0; index < count; index++) text.insert(text.length, 'x');
  const result = { clientId: doc.clientID, updates, text: text.toString() };
  doc.destroy();
  return result;
}

const cursorState = {
  name: 'Another user',
  color: '#000000',
  focusing: true,
  awarenessData: {},
  anchorPos: null,
  focusPos: null,
};

function awarenessUpdateOf(
  clientId: number,
  state: object | null = cursorState
) {
  const doc = new Doc();
  doc.clientID = clientId;
  const awareness = new Awareness(doc);
  awareness.setLocalState(state);
  const encoded = encodeAwarenessUpdate(awareness, [clientId]);
  doc.destroy();
  return Buffer.from(encoded).toString('base64');
}

function roomFor(overrides: Partial<Room> = {}): Room {
  return {
    id: 'general',
    organizationId,
    kind: 'channel',
    name: 'general',
    topic: null,
    description: null,
    visibility: 'public',
    permissions: {
      post: 'everyone',
      reply: 'everyone',
      mentionEveryone: 'everyone',
    },
    isDefault: false,
    archivedAt: null,
    memberCount: 1,
    createdById: null,
    createdAt: new Date(0),
    membership: {
      role: 'member',
      starredAt: null,
      sectionId: null,
      notify: null,
      mutedAt: null,
      closedAt: null,
    },
    archivedByName: null,
    ...overrides,
  };
}

/** A message in another room, which only `readers` may read. */
type EmbeddedFixture = StoredEmbeddedMessage & { readers: string[] };

function embeddedIn(
  roomId: string,
  kind: 'channel' | 'dm',
  readers: string[],
  deletedAt: Date | null = null
): EmbeddedFixture {
  return {
    readers,
    deletedAt,
    message: {
      id: `message-in-${roomId}`,
      parentId: null,
      body: `secret from ${roomId}`,
      room: { id: roomId, name: kind === 'dm' ? '' : roomId, kind },
      author: { id: 'alice', name: 'alice', image: null },
      createdAt: new Date(0),
      updatedAt: new Date(0),
    },
  };
}

function setup(
  room: Room = roomFor(),
  roomMembers = ['alice', 'bob'],
  liveblocks = new FakeLiveblocksGateway(),
  embedded: EmbeddedFixture[] = []
) {
  const canvases = new Map<
    string,
    Omit<StoredCanvasDocument, 'viewerRole' | 'roomPolicy'> & {
      deletedAt: Date | null;
      seededAt: Date | null;
      yjsImportedAt: Date | null;
      yjsImportStartedAt: Date | null;
      yjsState: Uint8Array | null;
      contentHash: string | null;
      initialMarkdown: string | null;
      sourceThreadId: string | null;
    }
  >();
  const shares = new Map<string, Map<string, CanvasRole>>();
  const yjsUpdates = new Map<string, Uint8Array[]>();
  let next = 0;
  const guard = (canvasId: string, write: () => void) => {
    const before = new Map(shares.get(canvasId));
    write();
    if (![...shares.get(canvasId)!.values()].includes('editor')) {
      shares.set(canvasId, before);
      throw Object.assign(new Error('LAST_EDITOR'), { code: 'LAST_EDITOR' });
    }
  };
  const asSeenBy = (userId: string): Room => ({
    ...room,
    membership: roomMembers.includes(userId) ? room.membership : null,
  });
  const visibleTo = (userId: string) => {
    const seen = asSeenBy(userId);
    return seen.visibility === 'public' || seen.membership !== null;
  };
  const read = (scope: CanvasScopeOf, id: string, includeDeleted = false) => {
    const row = canvases.get(id);
    return row?.organizationId === scope.organizationId &&
      (includeDeleted || !row.deletedAt)
      ? row
      : null;
  };
  const canvasOf = (
    row: NonNullable<ReturnType<typeof read>>,
    userId: string
  ): StoredCanvas => ({
    id: row.id,
    organizationId: row.organizationId,
    roomId: row.roomId,
    roomKind: row.roomKind,
    roomName: row.roomName,
    title: row.title,
    icon: row.icon,
    coverPreset: row.coverPreset,
    createdById: row.createdById,
    updatedByName: row.updatedByName,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    viewerRole: shares.get(row.id)?.get(userId) ?? null,
  });
  const metaOf = (
    row: NonNullable<ReturnType<typeof read>>,
    userId: string
  ): CanvasMeta => ({
    ...canvasOf(row, userId),
    roomPolicy: row.roomId === room.id ? asSeenBy(userId) : null,
  });
  const documentOf = (
    row: NonNullable<ReturnType<typeof read>>,
    userId: string
  ): StoredCanvasDocument => ({
    ...metaOf(row, userId),
    snapshotJson: row.snapshotJson,
    markdown: row.markdown,
  });
  const insert = (
    roomId: string | null,
    title: string,
    userId: string,
    seed: CanvasSeed = {}
  ) => {
    const id = `canvas-${++next}`;
    const row = {
      id,
      organizationId,
      roomId,
      roomKind: roomId ? room.kind : null,
      roomName: roomId && room.kind === 'channel' ? room.name : null,
      title,
      icon: null,
      coverPreset: null,
      createdById: userId,
      updatedByName: userId,
      createdAt: new Date(),
      updatedAt: new Date(),
      snapshotJson: seed.snapshotJson ?? null,
      markdown: seed.markdown ?? '',
      deletedAt: null,
      seededAt: null,
      yjsImportedAt: new Date(),
      yjsImportStartedAt: null,
      yjsState: null,
      contentHash: seed.contentHash ?? null,
      initialMarkdown: seed.initialMarkdown ?? null,
      sourceThreadId: seed.sourceThreadId ?? null,
    };
    canvases.set(id, row);
    shares.set(id, new Map(roomId ? [] : [[userId, 'editor']]));
    return documentOf(row, userId);
  };
  const workspaceUserNames = vi.fn<CanvasesRepository['workspaceUserNames']>(
    async () => new Map()
  );
  const repository = {
    findMeta: vi.fn<CanvasesRepository['findMeta']>(async (scope, id) => {
      const row = read(scope, id);
      return (
        row && {
          ...metaOf(row, scope.userId),
          yjsImportedAt: row.yjsImportedAt,
          yjsImportStartedAt: row.yjsImportStartedAt,
        }
      );
    }),
    findDocument: vi.fn<CanvasesRepository['findDocument']>(
      async (scope, id) => {
        const row = read(scope, id);
        return row && documentOf(row, scope.userId);
      }
    ),
    findYjsCheckpoint: async (scope, id) => {
      const row = read(scope, id);
      return (
        row && {
          ...metaOf(row, scope.userId),
          yjsState: row.yjsState,
          yjsWatermark: 0n,
          yjsImportedAt: row.yjsImportedAt,
          yjsImportStartedAt: row.yjsImportStartedAt,
        }
      );
    },
    claimYjsImport: async (id) => {
      const row = canvases.get(id);
      if (!row || row.deletedAt) return null;
      if (row.yjsImportedAt && !row.yjsImportStartedAt) return null;
      if (
        row.yjsImportStartedAt &&
        row.yjsImportStartedAt.getTime() >= Date.now() - 30_000
      ) {
        return null;
      }
      row.yjsImportStartedAt = new Date();
      return {
        startedAt: row.yjsImportStartedAt,
        phase: row.yjsImportedAt ? 'fence' : 'export',
      };
    },
    storeYjsImport: async (id, startedAt, update) => {
      const row = canvases.get(id);
      if (!row || row.yjsImportStartedAt !== startedAt) return 'importing';
      row.yjsImportedAt = new Date();
      if (update) {
        row.yjsState = update;
        row.seededAt ??= row.yjsImportedAt;
        return 'imported';
      }
      const result = row.seededAt ? 'reseeded' : 'empty';
      row.yjsImportStartedAt = null;
      row.seededAt = null;
      return result;
    },
    finishYjsImport: async (id, startedAt) => {
      const row = canvases.get(id);
      if (!row || row.yjsImportStartedAt !== startedAt) return false;
      row.yjsImportStartedAt = null;
      return true;
    },
    readImportedYjsUpdates: async (id) => {
      const row = canvases.get(id);
      if (!row?.yjsImportedAt || row.yjsImportStartedAt || row.deletedAt) {
        return null;
      }
      const updates = yjsUpdates.get(id) ?? [];
      return row.yjsState ? [row.yjsState, ...updates] : updates;
    },
    findAppendAccess: async (scope, id) => {
      const row = read(scope, id);
      return row && metaOf(row, scope.userId);
    },
    appendYjs: vi.fn<CanvasesRepository['appendYjs']>(
      async ({ canvasId, update }) => {
        const updates = yjsUpdates.get(canvasId) ?? [];
        yjsUpdates.set(canvasId, [...updates, update]);
      }
    ),
    compactCanvasYjs: vi.fn<CanvasesRepository['compactCanvasYjs']>(
      async () => {}
    ),
    sweepYjsPrunes: vi.fn<CanvasesRepository['sweepYjsPrunes']>(async () => {}),
    setAwareness: vi.fn<CanvasesRepository['setAwareness']>(async () => {}),
    clearAwareness: async () => {},
    findForLink: async (scope, id) => {
      const row = read(scope, id, true);
      return (
        row && {
          ...metaOf(row, scope.userId),
          markdown: row.markdown,
          deletedAt: row.deletedAt,
        }
      );
    },
    listInChannel: async (scope, roomId) =>
      [...canvases.values()]
        .filter((c) => c.roomId === roomId && !c.deletedAt)
        .map((c) => canvasOf(c, scope.userId)),
    createInChannel: async (scope, roomId, title, seed) =>
      insert(roomId, title, scope.userId, seed),
    createStandalone: async (scope, title, seed) =>
      insert(null, title, scope.userId, seed),
    list: vi.fn<CanvasesRepository['list']>(async (scope, canvasScope) =>
      [...canvases.values()]
        .filter(
          (row) => !row.deletedAt && row.organizationId === scope.organizationId
        )
        .map((row) => metaOf(row, scope.userId))
        .filter((row) =>
          row.roomId
            ? canvasScope !== 'shared' && visibleTo(scope.userId)
            : canvasScope !== 'channel' && row.viewerRole !== null
        )
    ),
    update: async (scope, id, patch) => {
      const row = read(scope, id);
      if (!row) return null;
      const updated = {
        ...row,
        ...patch,
        updatedByName: scope.userId,
        updatedAt: new Date(),
      };
      canvases.set(id, updated);
      return documentOf(updated, scope.userId);
    },
    claimBootstrap: async (id) => {
      const row = canvases.get(id)!;
      if (row.seededAt) return null;
      return {
        snapshotJson: row.snapshotJson && JSON.stringify(row.snapshotJson),
        initialMarkdown: row.initialMarkdown,
      };
    },
    saveSnapshot: async (scope, id, snapshot) => {
      const row = read(scope, id);
      if (!row) throw canvasError('NOT_FOUND');
      const saved = row.contentHash !== snapshot.contentHash;
      if (saved) canvases.set(id, { ...row, ...snapshot });
      return { saved, updatedAt: row.updatedAt };
    },
    softDelete: async (id) => {
      canvases.set(id, { ...canvases.get(id)!, deletedAt: new Date() });
    },
    listMembers: async (_scope, id) =>
      [...shares.get(id)!].map(([userId, role]) => ({
        userId,
        name: userId,
        email: `${userId}@test.local`,
        image: null,
        role,
        addedAt: new Date(0),
      })),
    share: async (_scope, id, userIds, role) =>
      guard(id, () => {
        for (const userId of userIds) shares.get(id)!.set(userId, role);
      }),
    setMemberRole: async (_scope, id, userId, role) =>
      guard(id, () => {
        if (shares.get(id)!.has(userId)) shares.get(id)!.set(userId, role);
      }),
    removeMember: async (_scope, id, userId) =>
      guard(id, () => shares.get(id)!.delete(userId)),
    findMessages: async (_org, ids) =>
      embedded.filter(({ message }) => ids.includes(message.id)),
    userNames: async (ids) => new Map(ids.map((id) => [id, id])),
    workspaceUserNames,
  } satisfies CanvasesRepository;
  const rooms = {
    find: vi.fn<RoomsRepository['find']>(async (scope, id) =>
      id === room.id ? asSeenBy(scope.userId) : null
    ),
    accessibleRoomIds: vi.fn<RoomsRepository['accessibleRoomIds']>(
      async (scope) => [
        ...(visibleTo(scope.userId) ? [room.id] : []),
        ...embedded
          .filter(({ readers }) => readers.includes(scope.userId))
          .map(({ message }) => message.room.id),
      ]
    ),
  } satisfies Partial<RoomsRepository>;
  const versions = new FakeCanvasVersionsRepository();
  const workspaceMembers = {
    count: async (_org: string, userIds: string[]) =>
      userIds.filter((id) => ['alice', 'bob', 'carol'].includes(id)).length,
  } as Partial<WorkspaceMembersRepository> as WorkspaceMembersRepository;
  const service = new CanvasesService(
    repository,
    rooms as Partial<RoomsRepository> as RoomsRepository,
    workspaceMembers,
    liveblocks,
    versions
  );
  const createLegacyCanvas: typeof service.create = async (viewer, input) => {
    const canvas = await service.create(viewer, input);
    canvases.get(canvas.id)!.yjsImportedAt = null;
    return canvas;
  };
  return {
    service,
    createLegacyCanvas,
    canvases,
    liveblocks,
    repository,
    rooms,
    versions,
    workspaceUserNames,
  };
}

describe('CanvasesService', () => {
  it('limits collaboration both per canvas and across all canvases for a user', async () => {
    const protect = vi.fn(async () => ({
      isErrored: () => false,
      isDenied: () => false,
    }));
    const withRule = vi.fn();
    withRule.mockReturnValue({ withRule, protect });
    const client = createProcedureClient(
      implement(contract.canvases.clearAwareness)
        .use(arcjet.collaboration)
        .handler(() => {}),
      {
        context: {
          request: {},
          user: { id: alice.userId },
          arcjet: { withRule },
        } as never,
      }
    );
    await client({ canvasId: 'one', clientId: '1' });
    await client({ canvasId: 'two', clientId: '1' });
    expect(withRule).toHaveBeenCalledWith([
      expect.objectContaining({
        characteristics: ['userId', 'canvasId'],
        max: 2_400,
      }),
      expect.objectContaining({
        characteristics: ['userId'],
        max: 7_200,
      }),
    ]);
    expect(protect.mock.calls).toEqual([
      [{}, { userId: alice.userId, canvasId: 'one' }],
      [{}, { userId: alice.userId, canvasId: 'two' }],
    ]);
  });

  it('supplies a fixed rate-limit bucket when the collaboration input lacks a canvas ID', async () => {
    const protect = vi.fn(async () => ({
      isErrored: () => false,
      isDenied: () => false,
    }));
    const withRule = vi.fn();
    withRule.mockReturnValue({ withRule, protect });
    const client = createProcedureClient(
      os
        .input(z.unknown())
        .use(arcjet.collaboration)
        .handler(() => {}),
      {
        context: {
          request: {},
          user: { id: alice.userId },
          arcjet: { withRule },
        } as never,
      }
    );

    await client({});
    await client({ clientId: '1' });

    expect(protect.mock.calls).toEqual([
      [{}, { userId: alice.userId, canvasId: '(missing canvasId)' }],
      [{}, { userId: alice.userId, canvasId: '(missing canvasId)' }],
    ]);
  });

  it('schedules compaction when the canvas refuses an append at the size limit', async () => {
    const { service, repository } = setup();
    const canvas = await service.create(alice, {});
    repository.appendYjs.mockRejectedValueOnce(
      canvasError('CANVAS_YJS_SIZE_LIMIT')
    );
    const defer = vi.fn();

    await expect(
      service.appendYjs(
        alice,
        {
          canvasId: canvas.id,
          clientId: '1',
          batchId: 'at-cap',
          update: 'AAA=',
        },
        defer
      )
    ).rejects.toMatchObject({ code: 'CANVAS_YJS_SIZE_LIMIT' });

    expect(defer).toHaveBeenCalledWith(expect.any(Promise));
    expect(repository.compactCanvasYjs).toHaveBeenCalledWith(canvas.id, {
      atSizeLimit: true,
    });
  });

  it('sweeps folded rows only after an authorized canvas open', async () => {
    const { service, repository } = setup();
    const canvas = await service.create(alice, {});
    const defer = vi.fn<(work: Promise<void>) => void>();

    await expect(service.openYjs(bob, canvas.id, defer)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(repository.sweepYjsPrunes).not.toHaveBeenCalled();
    expect(defer).not.toHaveBeenCalled();

    await expect(service.openYjs(alice, canvas.id, defer)).resolves.toEqual({
      yjsState: null,
      yjsWatermark: '0',
    });
    expect(defer).toHaveBeenCalledWith(expect.any(Promise));
    expect(repository.sweepYjsPrunes).toHaveBeenCalledOnce();
  });

  it('accepts at most 256 KiB of decoded Yjs update bytes', async () => {
    const { service, repository } = setup();
    const canvas = await service.create(alice, {});
    const input = { canvasId: canvas.id, clientId: '1', batchId: 'large' };
    const limit = 256 * 1024;
    expect(
      AppendCanvasYjsInputSchema.safeParse({
        ...input,
        update: Buffer.alloc(limit).toString('base64'),
      }).success
    ).toBe(true);
    const oversized = {
      ...input,
      update: Buffer.alloc(limit + 1).toString('base64'),
    };
    expect(AppendCanvasYjsInputSchema.safeParse(oversized).success).toBe(false);
    await expect(
      service.appendYjs(alice, oversized, vi.fn())
    ).rejects.toMatchObject({
      code: 'INVALID_YJS_UPDATE',
    });
    expect(repository.appendYjs).not.toHaveBeenCalled();
  });

  it.each([
    ['truncated payload', [1, 1, 1, 2, 123]],
    ['different client', [1, 2, 1, 2, 123, 125]],
    ['empty update', [0]],
    [
      'two entries for the same client',
      [2, 1, 1, 2, 123, 125, 1, 1, 2, 123, 125],
    ],
    ['trailing bytes', [1, 1, 1, 2, 123, 125, 0]],
    ['invalid JSON', [1, 1, 1, 1, 123]],
  ])('rejects awareness with %s before writing', async (_name, bytes) => {
    const { service, repository } = setup();
    const canvas = await service.create(alice, {});
    await expect(
      service.setAwareness(
        alice,
        {
          canvasId: canvas.id,
          clientId: '1',
          update: Buffer.from(bytes).toString('base64'),
        },
        'Alice'
      )
    ).rejects.toMatchObject({ code: 'INVALID_CANVAS_AWARENESS' });
    expect(repository.setAwareness).not.toHaveBeenCalled();
  });

  it.each([
    { focusing: true, anchorPos: {}, focusPos: {} },
    { ...cursorState, anchorPos: {} },
    { ...cursorState, focusPos: { type: { client: 1, clock: -1 } } },
    { ...cursorState, awarenessData: [] },
    { ...cursorState, unexpected: true },
  ])('rejects malformed cursor state %j', async (state) => {
    const { service, repository } = setup();
    const canvas = await service.create(alice, {});
    await expect(
      service.setAwareness(
        alice,
        {
          canvasId: canvas.id,
          clientId: '1',
          update: awarenessUpdateOf(1, state),
        },
        'Alice'
      )
    ).rejects.toMatchObject({ code: 'INVALID_CANVAS_AWARENESS' });
    expect(repository.setAwareness).not.toHaveBeenCalled();
  });

  it('stores the server identity and forwards a valid Yjs selection and removal', async () => {
    const { service, repository } = setup();
    const canvas = await service.create(alice, {});
    const doc = new Doc();
    const receiver = new Awareness(doc);
    const text = doc.getText('root');
    text.insert(0, 'x');
    const anchorPos = createRelativePositionFromTypeIndex(text, 0);
    const focusPos = createRelativePositionFromTypeIndex(text, 1, -1);
    const clientId = 0xffff_ffff;
    const set = (state: object | null) =>
      service.setAwareness(
        alice,
        {
          canvasId: canvas.id,
          clientId: clientId.toString(),
          update: awarenessUpdateOf(clientId, state),
        },
        'Alice'
      );
    await set({ ...cursorState, anchorPos, focusPos });
    const [stored] = repository.setAwareness.mock.calls[0]!;
    expect(stored).toMatchObject({
      canvasId: canvas.id,
      clientId: BigInt(clientId),
      userId: alice.userId,
      canWrite: true,
    });
    applyAwarenessUpdate(receiver, stored.update, null);
    expect(receiver.getStates().get(clientId)).toEqual({
      ...cursorState,
      name: 'Alice',
      color: cursorColorOf(alice.userId),
      anchorPos,
      focusPos,
    });
    await set(null);
    const [removed] = repository.setAwareness.mock.calls[1]!;
    applyAwarenessUpdate(receiver, removed.update, null);
    expect(receiver.getStates().has(clientId)).toBe(false);
    doc.destroy();
  });

  it('rejects malformed Yjs updates before they can block compaction', async () => {
    const { service, repository } = setup();
    const canvas = await service.create(alice, {});
    await expect(
      service.appendYjs(
        alice,
        {
          canvasId: canvas.id,
          clientId: '1',
          batchId: 'malformed',
          update: '/w==',
        },
        vi.fn()
      )
    ).rejects.toMatchObject({ code: 'INVALID_YJS_UPDATE' });
    expect(repository.appendYjs).not.toHaveBeenCalled();
  });

  it.each(['update', 'saveSnapshot'] as const)(
    'rejects %s when the canvas is deleted after load',
    async (method) => {
      const { service, canvases, repository, versions } = setup();
      const canvas = await service.create(alice, {});
      const before = canvases.get(canvas.id);
      const createIfDue = vi.spyOn(versions, 'createIfDue');
      const load = service.load.bind(service);
      vi.spyOn(service, 'load').mockImplementationOnce(async (...args) => {
        const loaded = await load(...args);
        await repository.softDelete(canvas.id);
        return loaded;
      });
      const patch = {
        canvasId: canvas.id,
        snapshotJson: { root: {} },
        markdown: 'Updated content',
      };

      await expect(
        method === 'update'
          ? service.update(alice, patch)
          : service.saveSnapshot(alice, {
              ...patch,
              contentHash: 'a'.repeat(64),
            })
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect(createIfDue).not.toHaveBeenCalled();
      expect(canvases.get(canvas.id)).toEqual({
        ...before,
        deletedAt: expect.any(Date),
      });
    }
  );

  it('returns the updated document and access with only the pre-write authorization read', async () => {
    const { service, repository, canvases, versions } = setup();
    const created = await service.create(alice, { roomId: 'general' });
    const snapshotJson = { root: { children: [] } };

    const updated = await service.update(bob, {
      canvasId: created.id,
      title: 'Updated spec',
      icon: '📄',
      coverPreset: 'mint',
      snapshotJson,
      markdown: '# Updated',
    });

    expect(repository.findMeta).toHaveBeenCalledExactlyOnceWith(
      bob,
      created.id
    );
    expect(repository.findDocument).not.toHaveBeenCalled();
    expect(updated).toEqual({
      id: created.id,
      organizationId,
      roomId: 'general',
      roomKind: 'channel',
      roomName: 'general',
      title: 'Updated spec',
      icon: '📄',
      coverPreset: 'mint',
      createdById: alice.userId,
      updatedByName: bob.userId,
      createdAt: created.createdAt,
      updatedAt: canvases.get(created.id)?.updatedAt,
      viewerRole: null,
      snapshotJson,
      markdown: '# Updated',
      access: {
        edit: true,
        comment: true,
        manageSharing: false,
        delete: false,
      },
    });
    expect(versions.rows).toMatchObject([
      {
        canvasId: created.id,
        trigger: 'auto',
        snapshotJson,
        markdown: '# Updated',
      },
    ]);
    await expect(service.get(bob, created.id)).resolves.toEqual(updated);
  });

  it('uses metadata for load, Liveblocks auth, and comment lists', async () => {
    const { service, repository, rooms, liveblocks, createLegacyCanvas } =
      setup(roomFor({ kind: 'dm', visibility: 'private' }));
    const content = { snapshotJson: { root: {} }, markdown: '# Draft' };
    const canvas = await createLegacyCanvas(alice, {
      ...content,
      roomId: 'general',
    });
    repository.findDocument.mockClear();
    rooms.find.mockClear();

    const list = vi
      .fn<CanvasCommentsRepository['list']>()
      .mockResolvedValue([]);
    const comments = new CanvasCommentsService(service, {
      list,
    } as Partial<CanvasCommentsRepository> as CanvasCommentsRepository);

    const loaded = await service.load(bob, canvas.id, 'view');
    expect(loaded.canvas).not.toHaveProperty('snapshotJson');
    expect(loaded.canvas).not.toHaveProperty('markdown');
    await service.liveblocksAuth(bob, canvas.id, { name: 'Bob' });
    expect(liveblocks.grants[0]?.permissions).toEqual(['room:write']);

    await expect(comments.list(bob, canvas.id)).resolves.toEqual([]);
    await expect(comments.list(carol, canvas.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(list).toHaveBeenCalledExactlyOnceWith(canvas.id);
    await expect(
      service.liveblocksAuth(carol, canvas.id, { name: 'Carol' })
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    expect(repository.findMeta).toHaveBeenCalledTimes(6);
    expect(repository.findDocument).not.toHaveBeenCalled();
    expect(rooms.find).not.toHaveBeenCalled();

    await expect(service.get(bob, canvas.id)).resolves.toMatchObject(content);
    expect(repository.findDocument).toHaveBeenCalledExactlyOnceWith(
      bob,
      canvas.id
    );
    expect(repository.findMeta).toHaveBeenCalledTimes(6);
    expect(rooms.find).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: 'public channel visitor',
      room: {},
      viewer: carol,
      read: true,
      edit: false,
    },
    {
      name: 'private channel outsider',
      room: { visibility: 'private' },
      viewer: carol,
      read: false,
      edit: false,
    },
    {
      name: 'private channel member',
      room: { visibility: 'private' },
      viewer: bob,
      read: true,
      edit: true,
    },
    {
      name: 'DM outsider',
      room: { kind: 'dm', visibility: 'private' },
      viewer: carol,
      read: false,
      edit: false,
    },
    {
      name: 'DM member',
      room: { kind: 'dm', visibility: 'private' },
      viewer: bob,
      read: true,
      edit: true,
    },
    {
      name: 'archived channel member',
      room: {},
      viewer: bob,
      archived: true,
      read: true,
      edit: false,
    },
  ] satisfies {
    name: string;
    room: Partial<Room>;
    viewer: CanvasViewerScope;
    archived?: boolean;
    read: boolean;
    edit: boolean;
  }[])(
    'lists canvases by scope for a $name',
    async ({ room: overrides, viewer, archived, read, edit }) => {
      const room = roomFor(overrides);
      const { service, repository, rooms } = setup(room);
      const inRoom = await service.create(alice, {
        roomId: room.id,
        markdown: 'Room body',
      });
      if (archived) room.archivedAt = new Date();
      const shared = await service.create(alice, { markdown: 'Shared body' });
      await service.create(alice, {});
      await service.share(alice, {
        canvasId: shared.id,
        userIds: [viewer.userId],
        role: 'viewer',
      });
      rooms.find.mockClear();

      const [all, channel, standalone] = await Promise.all([
        service.list(viewer, 'all'),
        service.list(viewer, 'channel'),
        service.list(viewer, 'shared'),
      ]);

      expect(all.map((canvas) => canvas.id)).toEqual(
        read ? [inRoom.id, shared.id] : [shared.id]
      );
      expect(channel.map((canvas) => canvas.id)).toEqual(
        read ? [inRoom.id] : []
      );
      expect(standalone.map((canvas) => canvas.id)).toEqual([shared.id]);
      if (read) {
        expect(channel[0]?.access).toMatchObject({ edit, comment: edit });
      }
      for (const canvas of all) {
        expect(canvas).not.toHaveProperty('markdown');
        expect(canvas).not.toHaveProperty('snapshotJson');
        expect(canvas).not.toHaveProperty('roomPolicy');
      }
      expect(repository.list.mock.calls).toEqual([
        [viewer, 'all'],
        [viewer, 'channel'],
        [viewer, 'shared'],
      ]);
      expect(rooms.find).not.toHaveBeenCalled();
      expect(rooms.accessibleRoomIds).not.toHaveBeenCalled();
    }
  );

  it('adds a new canvas to the channel on every create, listed oldest first', async () => {
    const { service } = setup();
    expect(await service.listRoomCanvases(alice, 'general')).toEqual([]);

    const first = await service.create(alice, { roomId: 'general' });
    const second = await service.create(bob, { roomId: 'general' });

    expect(second.id).not.toBe(first.id);
    expect(first).toMatchObject({
      title: 'Untitled',
      roomKind: 'channel',
      roomName: 'general',
    });
    expect(
      (await service.listRoomCanvases(bob, 'general')).map((c) => c.id)
    ).toEqual([first.id, second.id]);
  });

  it('does not read canvases when room authorization denies access', async () => {
    const { service, repository } = setup(roomFor({ visibility: 'private' }));
    const list = vi
      .spyOn(repository, 'listInChannel')
      .mockRejectedValue(new Error('Room canvases read failed'));

    await expect(
      service.listRoomCanvases(carol, 'general')
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(list).not.toHaveBeenCalled();
  });

  it('sets and clears the icon and cover', async () => {
    const { service } = setup();
    const canvas = await service.create(alice, { roomId: 'general' });

    expect(
      await service.update(bob, {
        canvasId: canvas.id,
        icon: '🚀',
        coverPreset: 'ocean',
      })
    ).toMatchObject({ icon: '🚀', coverPreset: 'ocean' });
    expect(
      await service.update(bob, {
        canvasId: canvas.id,
        icon: null,
        coverPreset: null,
      })
    ).toMatchObject({ icon: null, coverPreset: null });
  });

  it('keeps a DM canvas to the people in the DM, with no room name', async () => {
    const { service } = setup(
      roomFor({ kind: 'dm', visibility: 'private', name: 'dm-key' }),
      ['alice', 'bob']
    );
    const canvas = await service.create(alice, { roomId: 'general' });

    expect(canvas).toMatchObject({ roomKind: 'dm', roomName: null });
    expect(
      (await service.listRoomCanvases(bob, 'general')).map((c) => c.id)
    ).toEqual([canvas.id]);
    expect((await service.list(bob, 'all')).map((c) => c.id)).toEqual([
      canvas.id,
    ]);
    await expect(
      service.listRoomCanvases(carol, 'general')
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await service.list(carol, 'all')).toEqual([]);
  });

  it('hides a private channel canvas from people outside the channel', async () => {
    const { service } = setup(roomFor({ visibility: 'private' }), ['alice']);
    const canvas = await service.create(alice, { roomId: 'general' });

    await expect(service.get(carol, canvas.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      service.listRoomCanvases(carol, 'general')
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      service.update(carol, { canvasId: canvas.id, markdown: 'x' })
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await service.list(carol, 'all')).toEqual([]);
  });

  it('leaves an archived channel canvas readable but refuses edits', async () => {
    const room = roomFor();
    const { service } = setup(room);
    const canvas = await service.create(alice, { roomId: 'general' });
    room.archivedAt = new Date();

    expect((await service.get(alice, canvas.id)).access).toEqual({
      edit: false,
      comment: false,
      manageSharing: false,
      delete: false,
    });
    await expect(
      service.update(alice, { canvasId: canvas.id, markdown: 'x' })
    ).rejects.toMatchObject({ code: 'CHANNEL_ARCHIVED' });
    expect(await service.list(alice, 'all')).toHaveLength(1);
  });

  it('refuses a channel canvas in an archived channel before it exists', async () => {
    const { service } = setup(roomFor({ archivedAt: new Date() }));
    await expect(
      service.create(alice, { roomId: 'general' })
    ).rejects.toMatchObject({ code: 'CHANNEL_ARCHIVED' });
  });

  it('shares a standalone canvas, then changes and removes roles', async () => {
    const { service } = setup();
    const canvas = await service.create(alice, { title: 'Plan' });
    await expect(service.get(bob, canvas.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    await service.share(alice, {
      canvasId: canvas.id,
      userIds: ['bob'],
      role: 'viewer',
    });
    expect((await service.get(bob, canvas.id)).access.edit).toBe(false);
    await expect(
      service.update(bob, { canvasId: canvas.id, markdown: 'x' })
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      service.share(bob, {
        canvasId: canvas.id,
        userIds: ['carol'],
        role: 'viewer',
      })
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(service.get(carol, canvas.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    await service.updateMemberRole(alice, {
      canvasId: canvas.id,
      userId: 'bob',
      role: 'editor',
    });
    await service.update(bob, { canvasId: canvas.id, markdown: '# Plan' });
    expect(
      (await service.listMembers(alice, canvas.id)).map((m) => m.role)
    ).toEqual(['editor', 'editor']);

    await service.removeMember(alice, { canvasId: canvas.id, userId: 'bob' });
    await expect(service.get(bob, canvas.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('refuses to share with someone outside the workspace', async () => {
    const { service } = setup();
    const canvas = await service.create(alice, {});
    await expect(
      service.share(alice, {
        canvasId: canvas.id,
        userIds: ['stranger'],
        role: 'viewer',
      })
    ).rejects.toMatchObject({ code: 'NOT_A_MEMBER' });
  });

  it('keeps the last editor', async () => {
    const { service } = setup();
    const canvas = await service.create(alice, {});
    await expect(
      service.updateMemberRole(alice, {
        canvasId: canvas.id,
        userId: 'alice',
        role: 'viewer',
      })
    ).rejects.toMatchObject({ code: 'LAST_EDITOR' });
    await expect(
      service.removeMember(alice, { canvasId: canvas.id, userId: 'alice' })
    ).rejects.toMatchObject({ code: 'LAST_EDITOR' });
  });

  it('drops a deleted canvas from the channel tabs', async () => {
    const { service } = setup();
    const first = await service.create(alice, { roomId: 'general' });
    await expect(service.delete(bob, first.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });

    await service.delete(alice, first.id);

    await expect(service.get(alice, first.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await service.listRoomCanvases(alice, 'general')).toEqual([]);
  });

  it('deletes the live room with the canvas', async () => {
    const { service, liveblocks } = setup();
    const canvas = await service.create(alice, { roomId: 'general' });
    await service.delete(alice, canvas.id);
    expect(liveblocks.deletedRooms).toEqual([`canvas:org:${canvas.id}`]);
  });

  it('deletes the canvas even when its live room cannot be removed', async () => {
    const liveblocks = new FakeLiveblocksGateway();
    liveblocks.deleteRoom = () => Promise.reject(new Error('down'));
    const { service } = setup(roomFor(), ['alice', 'bob'], liveblocks);
    const canvas = await service.create(alice, {});
    await service.delete(alice, canvas.id);
    await expect(service.get(alice, canvas.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('CanvasesService AI drafts', () => {
  const snapshotJson = { root: { children: [], type: 'root' } };
  const draft = {
    title: 'Search filters',
    initialMarkdown: '## Scope',
    markdown: '## Scope',
    snapshotJson,
    sourceThreadId: 'message-in-product',
    sourceMessageIds: ['message-in-product'],
    versionTrigger: 'ai_draft' as const,
  };
  const thread = () => [embeddedIn('product', 'channel', ['alice'])];

  it('creates the channel canvas with the draft and records it as version 1', async () => {
    const { service, canvases, repository, versions } = setup(
      roomFor(),
      ['alice', 'bob'],
      undefined,
      thread()
    );

    const canvas = await service.create(alice, { ...draft, roomId: 'general' });

    const stored = canvases.get(canvas.id);
    expect(canvas).toEqual({
      id: 'canvas-1',
      organizationId,
      roomId: 'general',
      roomKind: 'channel',
      roomName: 'general',
      title: 'Search filters',
      icon: null,
      coverPreset: null,
      createdById: alice.userId,
      updatedByName: alice.userId,
      createdAt: stored?.createdAt,
      updatedAt: stored?.updatedAt,
      viewerRole: null,
      snapshotJson,
      markdown: '## Scope',
      access: { edit: true, comment: true, manageSharing: false, delete: true },
    });
    expect(repository.findDocument).not.toHaveBeenCalled();
    expect(repository.findMeta).not.toHaveBeenCalled();
    await expect(service.get(alice, canvas.id)).resolves.toEqual(canvas);
    expect(canvases.get(canvas.id)).toMatchObject({
      snapshotJson,
      initialMarkdown: '## Scope',
      sourceThreadId: 'message-in-product',
    });
    expect(versions.rows).toMatchObject([
      { canvasId: canvas.id, trigger: 'ai_draft', label: null, author: null },
    ]);
    expect(await service.claimBootstrap(alice, canvas.id)).toEqual({
      claimed: true,
      snapshotJson: JSON.stringify(snapshotJson),
      initialMarkdown: '## Scope',
    });
  });

  it('refuses a channel canvas from someone who cannot post', async () => {
    const { service } = setup(roomFor(), ['alice']);
    await expect(
      service.create(carol, { roomId: 'general' })
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('creates a standalone draft only its creator can open', async () => {
    const { service, repository } = setup(
      roomFor(),
      ['alice', 'bob'],
      undefined,
      thread()
    );

    const canvas = await service.create(alice, draft);

    expect(repository.findDocument).not.toHaveBeenCalled();
    expect(repository.findMeta).not.toHaveBeenCalled();
    expect(canvas).toMatchObject({
      roomId: null,
      roomKind: null,
      roomName: null,
      title: 'Search filters',
      viewerRole: 'editor',
      access: { edit: true, comment: true, manageSharing: true, delete: true },
    });
    await expect(service.get(alice, canvas.id)).resolves.toEqual(canvas);
    await expect(service.get(bob, canvas.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await service.list(bob, 'all')).toEqual([]);
  });

  it('refuses source messages the creator cannot read', async () => {
    const { service, canvases } = setup(
      roomFor(),
      ['alice', 'bob'],
      undefined,
      thread()
    );

    await expect(service.create(bob, draft)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      service.create(alice, { ...draft, sourceMessageIds: ['invented'] })
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(canvases.size).toBe(0);
  });
});

describe('CanvasesService embedded messages', () => {
  const embeds = [
    embeddedIn('general-2', 'channel', ['alice', 'bob']),
    embeddedIn('private-ops', 'channel', ['alice']),
    embeddedIn('alice-bob-dm', 'dm', ['alice', 'bob']),
    embeddedIn('gone', 'channel', ['alice', 'bob'], new Date()),
  ];
  const [open, ops, dm, gone] = embeds.map(({ message }) => message.id) as [
    string,
    string,
    string,
    string,
  ];

  async function sharedCanvas() {
    const context = setup(roomFor(), ['alice', 'bob'], undefined, embeds);
    const canvas = await context.service.create(alice, {});
    await context.service.share(alice, {
      canvasId: canvas.id,
      userIds: ['bob', 'carol'],
      role: 'viewer',
    });
    return { ...context, canvas };
  }

  it('returns a message from a room the viewer reads, in the order asked', async () => {
    const { service, canvas } = await sharedCanvas();
    const results = await service.embeddedMessages(bob, {
      canvasId: canvas.id,
      messageIds: [dm, open],
    });
    expect(results.map((each) => each.status)).toEqual(['ok', 'ok']);
    expect(results[1]).toMatchObject({
      messageId: open,
      message: { body: 'secret from general-2' },
    });
  });

  it('returns a private channel message as inaccessible to someone outside it', async () => {
    const { service, canvas } = await sharedCanvas();
    expect(
      await service.embeddedMessages(bob, {
        canvasId: canvas.id,
        messageIds: [ops],
      })
    ).toEqual([{ messageId: ops, status: 'inaccessible' }]);
    expect(
      await service.embeddedMessages(alice, {
        canvasId: canvas.id,
        messageIds: [ops],
      })
    ).toMatchObject([{ status: 'ok' }]);
  });

  it('returns a DM message as inaccessible to a third person', async () => {
    const { service, canvas } = await sharedCanvas();
    expect(
      await service.embeddedMessages(carol, {
        canvasId: canvas.id,
        messageIds: [dm],
      })
    ).toEqual([{ messageId: dm, status: 'inaccessible' }]);
  });

  it('returns a deleted or unknown message as deleted', async () => {
    const { service, canvas } = await sharedCanvas();
    expect(
      await service.embeddedMessages(bob, {
        canvasId: canvas.id,
        messageIds: [gone, 'never-existed'],
      })
    ).toEqual([
      { messageId: gone, status: 'deleted' },
      { messageId: 'never-existed', status: 'deleted' },
    ]);
  });

  it('does not read rooms or messages when canvas authorization denies access', async () => {
    const { service, repository, rooms } = setup(
      roomFor(),
      ['alice', 'bob'],
      undefined,
      embeds
    );
    const canvas = await service.create(alice, {});
    const findMessages = vi
      .spyOn(repository, 'findMessages')
      .mockRejectedValue(new Error('Messages read failed'));
    rooms.accessibleRoomIds.mockRejectedValue(new Error('Rooms read failed'));

    await expect(
      service.embeddedMessages(bob, { canvasId: canvas.id, messageIds: [open] })
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(rooms.accessibleRoomIds).not.toHaveBeenCalled();
    expect(findMessages).not.toHaveBeenCalled();
  });
});

describe('CanvasesService link cards', () => {
  it('returns inaccessible for a missing canvas', async () => {
    const { service } = setup();

    expect(await service.linkCard(alice, 'missing')).toEqual({
      status: 'inaccessible',
    });
  });

  it.each([carol, viewerOf('carol', 'admin')])(
    'hides a live private channel canvas from a workspace $workspaceRole outside the channel',
    async (viewer) => {
      const { service, workspaceUserNames } = setup(
        roomFor({ visibility: 'private' }),
        ['alice']
      );
      const canvas = await service.create(alice, {
        roomId: 'general',
        markdown: 'Hi <@alice>',
      });

      expect(await service.linkCard(viewer, canvas.id)).toEqual({
        status: 'inaccessible',
      });
      expect(workspaceUserNames).not.toHaveBeenCalled();
    }
  );

  it('shows a DM canvas to members without exposing a room name', async () => {
    const { service } = setup(
      roomFor({ kind: 'dm', visibility: 'private', name: 'dm-key' })
    );
    const canvas = await service.create(alice, { roomId: 'general' });

    expect(await service.linkCard(bob, canvas.id)).toMatchObject({
      status: 'ok',
      canvas: { id: canvas.id, roomKind: 'dm', roomName: null },
    });
    expect(await service.linkCard(carol, canvas.id)).toEqual({
      status: 'inaccessible',
    });
  });

  it('returns the shared room canvas with a capped plain-text excerpt', async () => {
    const { service } = setup(roomFor({ visibility: 'private' }));
    const canvas = await service.create(alice, {
      roomId: 'general',
      title: 'Project plan',
      markdown: `# Project plan\n\n- **Read** the [brief](https://example.com).\n\n${'x'.repeat(200)}`,
    });
    const updated = await service.update(alice, {
      canvasId: canvas.id,
      icon: '📋',
      coverPreset: 'ocean',
    });
    const start = 'Project plan Read the brief. ';

    expect(await service.linkCard(bob, canvas.id)).toEqual({
      status: 'ok',
      canvas: {
        id: canvas.id,
        title: 'Project plan',
        icon: '📋',
        coverPreset: 'ocean',
        roomId: 'general',
        roomKind: 'channel',
        roomName: 'general',
        excerpt: start + 'x'.repeat(200 - start.length),
        updatedAt: updated.updatedAt,
        updatedByName: 'alice',
      },
    });
  });

  it('keeps the text of canvas task lists, tables, and toggles', async () => {
    const { service } = setup();
    const canvas = await service.create(alice, {
      title: 'Project plan',
      markdown: [
        '- [x] Done',
        '',
        '---',
        '',
        '| Role | Name |',
        '| --- | --- |',
        '| Lead | Alice |',
        '',
        '<details><summary>Next</summary>',
        '',
        'Send it.',
        '',
        '</details>',
      ].join('\n'),
    });

    expect(await service.linkCard(alice, canvas.id)).toMatchObject({
      status: 'ok',
      canvas: { excerpt: 'Done Role Name Lead Alice Next Send it.' },
    });
  });

  it('preserves code and link labels, strips attributed tags, and decodes entities', async () => {
    const { service } = setup();
    const canvas = await service.create(alice, {
      markdown: [
        '<details open><summary title="a > b">R&amp;D</summary>',
        '`snake_case` [doc](https://example.test/wiki_(x(y)) "a ) title")',
        '&#x1F680; &#65; &lt;ok&gt;</details>',
        '```ts',
        'const snake_case = "*literal*";',
        '```',
      ].join('\n'),
    });

    expect(await service.linkCard(alice, canvas.id)).toMatchObject({
      status: 'ok',
      canvas: {
        excerpt: 'R&D snake_case doc 🚀 A <ok> const snake_case = "*literal*";',
      },
    });
  });

  it('keeps later lines after an unclosed link destination', async () => {
    const { service } = setup();
    const canvas = await service.create(alice, {
      markdown: 'See [the plan](draft\n\nThe deadline is Friday.',
    });

    expect(await service.linkCard(alice, canvas.id)).toMatchObject({
      status: 'ok',
      canvas: { excerpt: 'See the plan The deadline is Friday.' },
    });
  });

  it('renders a line-start inline code span and parses the following prose', async () => {
    const { service, workspaceUserNames } = setup();
    workspaceUserNames.mockResolvedValue(new Map([['alice', 'Alice']]));
    const canvas = await service.create(alice, {
      markdown: '```x_y```\n\nAfter **review** <@alice>',
    });

    expect(await service.linkCard(alice, canvas.id)).toMatchObject({
      status: 'ok',
      canvas: { excerpt: 'x_y After review @Alice' },
    });
  });

  it('resolves unique mention IDs in the canvas workspace and drops missing names', async () => {
    const { service, workspaceUserNames } = setup();
    workspaceUserNames.mockResolvedValue(new Map([['usr_member', 'Bao']]));
    const canvas = await service.create(alice, {
      markdown: 'Hi <@usr_member> <@usr_outside> and <@usr_member>.',
    });

    expect(await service.linkCard(alice, canvas.id)).toMatchObject({
      status: 'ok',
      canvas: { excerpt: 'Hi @Bao and @Bao.' },
    });
    expect(workspaceUserNames).toHaveBeenCalledExactlyOnceWith(organizationId, [
      'usr_member',
      'usr_outside',
    ]);
  });

  it.each([
    [197, ''],
    [195, '👩‍💻'],
  ])(
    'fits a whole grapheme within the excerpt cap after %i ASCII characters',
    async (length, emoji) => {
      const { service } = setup();
      const prefix = 'a'.repeat(length);
      const canvas = await service.create(alice, {
        markdown: `${prefix}👩‍💻tail`,
      });

      expect(await service.linkCard(alice, canvas.id)).toMatchObject({
        status: 'ok',
        canvas: { excerpt: prefix + emoji },
      });
    }
  );

  it('builds a link card for 200,000 unmatched brackets in under 100 ms', async () => {
    const { service } = setup();
    const canvas = await service.create(alice, {
      markdown: '['.repeat(200_000),
    });

    const started = performance.now();
    const card = await service.linkCard(alice, canvas.id);
    const elapsed = performance.now() - started;

    console.info(`200,000-bracket link card took ${elapsed.toFixed(2)} ms`);
    expect(elapsed).toBeLessThan(100);
    expect(card).toMatchObject({
      status: 'ok',
      canvas: { excerpt: '['.repeat(200) },
    });
  });

  it('returns inaccessible for a standalone canvas the viewer cannot open', async () => {
    const { service } = setup();
    const canvas = await service.create(alice, {
      title: 'Private plan',
      markdown: 'Private content',
    });

    expect(await service.linkCard(bob, canvas.id)).toEqual({
      status: 'inaccessible',
    });
  });

  it('returns a shared standalone card until the viewer loses the share', async () => {
    const { service } = setup();
    const canvas = await service.create(alice, { title: 'Shared plan' });
    await service.share(alice, {
      canvasId: canvas.id,
      userIds: [bob.userId],
      role: 'viewer',
    });

    expect(await service.linkCard(bob, canvas.id)).toMatchObject({
      status: 'ok',
      canvas: { id: canvas.id, roomId: null, roomKind: null, roomName: null },
    });

    await service.removeMember(alice, {
      canvasId: canvas.id,
      userId: bob.userId,
    });
    const missing = await service.linkCard(bob, 'missing');
    expect(missing).toEqual({ status: 'inaccessible' });
    expect(await service.linkCard(bob, canvas.id)).toEqual(missing);
  });

  it('returns inaccessible for a canvas from another workspace', async () => {
    const { service } = setup();
    const canvas = await service.create(alice, {
      roomId: 'general',
      title: 'Workspace plan',
      markdown: 'Workspace content',
    });

    expect(
      await service.linkCard(
        { ...alice, organizationId: 'another-workspace' },
        canvas.id
      )
    ).toEqual({ status: 'inaccessible' });
  });

  it('returns deleted only to viewers who could open the canvas', async () => {
    const { service } = setup(roomFor({ visibility: 'private' }));
    const canvas = await service.create(alice, {
      roomId: 'general',
      title: 'Private channel plan',
    });
    await service.delete(alice, canvas.id);

    expect(await service.linkCard(bob, canvas.id)).toEqual({
      status: 'deleted',
    });
    expect(await service.linkCard(carol, canvas.id)).toEqual({
      status: 'inaccessible',
    });
  });
});

describe('CanvasesService live collaboration', () => {
  const user = { name: 'Alice', image: null };
  const write = ['room:write'];
  const read = ['room:read', 'room:presence:write'];
  const shareWithBob = async (
    service: CanvasesService,
    canvasId: string,
    role: CanvasRole
  ) => service.share(alice, { canvasId, userIds: ['bob'], role });

  it('grants an editor write access to the canvas room alone', async () => {
    const { service, liveblocks, createLegacyCanvas } = setup();
    const canvas = await createLegacyCanvas(alice, { roomId: 'general' });

    const auth = await service.liveblocksAuth(alice, canvas.id, user);

    const roomId = `canvas:org:${canvas.id}`;
    expect(auth).toEqual({
      enabled: true,
      token: 'token-1',
      roomId,
      color: expect.stringMatching(/^#[0-9a-f]{6}$/),
    });
    expect(liveblocks.grants).toEqual([
      {
        userId: 'alice',
        userInfo: { ...user, color: auth.enabled && auth.color },
        roomId,
        permissions: write,
      },
    ]);
  });

  it('gives a person the same cursor color on every canvas', async () => {
    const { service, createLegacyCanvas } = setup();
    const a = await createLegacyCanvas(alice, {});
    const b = await createLegacyCanvas(alice, {});
    const first = await service.liveblocksAuth(alice, a.id, user);
    const second = await service.liveblocksAuth(alice, b.id, user);
    expect(first.enabled && first.color).toBe(second.enabled && second.color);
  });

  it('grants a viewer read access and cursors only', async () => {
    const { service, liveblocks, createLegacyCanvas } = setup();
    const canvas = await createLegacyCanvas(alice, {});
    await shareWithBob(service, canvas.id, 'viewer');

    await service.liveblocksAuth(bob, canvas.id, user);

    expect(liveblocks.grants[0]?.permissions).toEqual(read);
  });

  it('leaves an archived channel canvas read-only in its room', async () => {
    const room = roomFor();
    const { service, liveblocks, createLegacyCanvas } = setup(room);
    const canvas = await createLegacyCanvas(alice, { roomId: 'general' });
    room.archivedAt = new Date();

    await service.liveblocksAuth(alice, canvas.id, user);

    expect(liveblocks.grants[0]?.permissions).toEqual(read);
  });

  it('refuses a token to anyone who cannot read the canvas', async () => {
    const { service, liveblocks, createLegacyCanvas } = setup(
      roomFor({ visibility: 'private' }),
      ['alice']
    );
    const channel = await createLegacyCanvas(alice, { roomId: 'general' });
    const standalone = await createLegacyCanvas(alice, {});

    for (const canvasId of [channel.id, standalone.id, 'missing']) {
      await expect(
        service.liveblocksAuth(carol, canvasId, user)
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
    expect(liveblocks.grants).toEqual([]);
  });

  it('refuses a token once someone is removed from the canvas', async () => {
    const { service, liveblocks, createLegacyCanvas } = setup();
    const canvas = await createLegacyCanvas(alice, {});
    await shareWithBob(service, canvas.id, 'editor');
    await service.removeMember(alice, { canvasId: canvas.id, userId: 'bob' });

    await expect(
      service.liveblocksAuth(bob, canvas.id, user)
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(liveblocks.grants).toEqual([]);
  });

  it('answers enabled: false without a Liveblocks key, after checking access', async () => {
    const { service, createLegacyCanvas } = setup(
      roomFor(),
      ['alice', 'bob'],
      new FakeLiveblocksGateway(false)
    );
    const canvas = await createLegacyCanvas(alice, {});

    expect(await service.liveblocksAuth(alice, canvas.id, user)).toEqual({
      enabled: false,
    });
    await expect(
      service.liveblocksAuth(carol, canvas.id, user)
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('lets editors read the first seed until it is persisted', async () => {
    const { service, canvases } = setup();
    const canvas = await service.create(alice, { roomId: 'general' });
    canvases.get(canvas.id)!.initialMarkdown = '# Draft';

    const claims = await Promise.all([
      service.claimBootstrap(alice, canvas.id),
      service.claimBootstrap(bob, canvas.id),
      service.claimBootstrap(alice, canvas.id),
    ]);

    expect(claims).toEqual(
      Array(3).fill({
        claimed: true,
        snapshotJson: null,
        initialMarkdown: '# Draft',
      })
    );
    expect(canvases.get(canvas.id)?.seededAt).toBeNull();
  });

  it('never lets a viewer claim the seed', async () => {
    const { service, canvases } = setup();
    const canvas = await service.create(alice, {});
    await shareWithBob(service, canvas.id, 'viewer');

    expect(await service.claimBootstrap(bob, canvas.id)).toEqual({
      claimed: false,
      snapshotJson: null,
      initialMarkdown: null,
    });
    expect(canvases.get(canvas.id)!.seededAt).toBeNull();
  });

  it('skips a snapshot save whose hash matches the stored one', async () => {
    const { service } = setup();
    const canvas = await service.create(alice, {});
    const snapshot = {
      canvasId: canvas.id,
      snapshotJson: { root: {} },
      markdown: 'Hello',
      contentHash: 'a'.repeat(64),
    };

    expect((await service.saveSnapshot(alice, snapshot)).saved).toBe(true);
    expect((await service.saveSnapshot(alice, snapshot)).saved).toBe(false);
    const next = { markdown: 'Hello again', contentHash: 'b'.repeat(64) };
    expect(
      (await service.saveSnapshot(alice, { ...snapshot, ...next })).saved
    ).toBe(true);
    expect((await service.get(alice, canvas.id)).markdown).toBe('Hello again');
  });

  it('refuses a snapshot from a viewer', async () => {
    const { service } = setup();
    const canvas = await service.create(alice, {});
    await shareWithBob(service, canvas.id, 'viewer');
    await expect(
      service.saveSnapshot(bob, {
        canvasId: canvas.id,
        snapshotJson: { root: {} },
        markdown: '',
        contentHash: 'a'.repeat(64),
      })
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

const connectionString = process.env.TEST_DATABASE_URL;

describe('Liveblocks import', () => {
  it('returns a domain error for an unconfigured legacy import without taking a claim', async () => {
    const { service, canvases, liveblocks, createLegacyCanvas } = setup(
      roomFor(),
      ['alice'],
      new FakeLiveblocksGateway(false)
    );
    const canvas = await createLegacyCanvas(alice, {});
    const exportYjs = vi.spyOn(liveblocks, 'exportYjs');
    await expect(service.openYjs(alice, canvas.id)).rejects.toMatchObject({
      code: 'CANVAS_IMPORT_UNAVAILABLE',
    });
    expect(canvases.get(canvas.id)?.yjsImportStartedAt).toBeNull();
    expect(exportYjs).not.toHaveBeenCalled();
  });

  it('withholds a token when the import claims the canvas during authorization', async () => {
    const { service, liveblocks, createLegacyCanvas } = setup();
    const canvas = await createLegacyCanvas(alice, {});
    const authorized = gate();
    vi.spyOn(liveblocks, 'authorize').mockImplementationOnce(async () => {
      await authorized.promise;
      return 'legacy-token';
    });
    const authorization = service.liveblocksAuth(alice, canvas.id, {
      name: 'Alice',
    });
    await vi.waitFor(() => expect(liveblocks.authorize).toHaveBeenCalledOnce());
    await service.openYjs(alice, canvas.id);
    authorized.open();
    await expect(authorization).resolves.toEqual({ enabled: false });
  });

  it('retries the fence from the saved checkpoint after a deletion failure', async () => {
    const { service, liveblocks, canvases, createLegacyCanvas } = setup();
    const canvas = await createLegacyCanvas(alice, {});
    const roomId = liveblocksRoomId(alice.organizationId, canvas.id);
    const update = textUpdates(1).updates[0]!;
    liveblocks.rooms.set(roomId, update);
    const read = vi.spyOn(liveblocks, 'exportYjs');
    vi.spyOn(liveblocks, 'deleteRoom').mockRejectedValueOnce(
      new Error('Unavailable')
    );

    await expect(service.openYjs(alice, canvas.id)).rejects.toThrow(
      'Unavailable'
    );
    await expect(
      service.liveblocksAuth(alice, canvas.id, { name: 'Alice' })
    ).resolves.toEqual({ enabled: false });
    await expect(service.openYjs(alice, canvas.id)).resolves.toEqual({
      importing: true,
    });

    canvases.get(canvas.id)!.yjsImportStartedAt = new Date(0);
    await expect(service.openYjs(alice, canvas.id)).resolves.toEqual({
      yjsState: Buffer.from(update).toString('base64'),
      yjsWatermark: '0',
    });
    expect(read).toHaveBeenCalledExactlyOnceWith(roomId);
    expect(liveblocks.disconnectedRooms).toEqual([roomId]);
    expect(liveblocks.deletedRooms).toEqual([roomId]);
  });
});

describe('Liveblocks sweep', () => {
  it('recovers edits from a recreated room whose export exceeds the append limit', async () => {
    const { service, liveblocks, repository, createLegacyCanvas } = setup();
    const canvas = await createLegacyCanvas(alice, {});
    const roomId = liveblocksRoomId(alice.organizationId, canvas.id);
    const doc = new Doc();
    const original = 'x'.repeat(CANVAS_YJS_UPDATE_MAX_BYTES);
    doc.getText().insert(0, original);
    liveblocks.rooms.set(roomId, Uint8Array.from(encodeStateAsUpdate(doc)));
    await service.openYjs(alice, canvas.id);
    expect(await liveblocks.roomExists(roomId)).toBe(false);

    doc.getText().insert(original.length, 'recovered');
    const exported = Uint8Array.from(encodeStateAsUpdate(doc));
    doc.destroy();
    expect(exported.byteLength).toBeGreaterThan(CANVAS_YJS_UPDATE_MAX_BYTES);
    liveblocks.rooms.set(roomId, exported);
    liveblocks.connectedRooms.add(roomId);

    const result = await sweepLiveblocksRoom(repository, liveblocks, canvas);
    expect(result.status).toBe('deleted');
    expect(await liveblocks.roomExists(roomId)).toBe(false);
    expect(liveblocks.disconnectedRooms).toEqual([roomId, roomId]);
    expect(repository.appendYjs).toHaveBeenCalledOnce();
    const recovered = new Doc();
    for (const update of (await repository.readImportedYjsUpdates(canvas.id)) ??
      []) {
      applyUpdate(recovered, update);
    }
    expect(recovered.getText().toString()).toBe(original + 'recovered');
    recovered.destroy();

    await expect(
      sweepLiveblocksRoom(repository, liveblocks, canvas)
    ).resolves.toEqual({
      status: 'missing',
    });
    expect(repository.appendYjs).toHaveBeenCalledOnce();
  });

  it('recovers a delete-only edit once when room deletion needs a retry', async () => {
    const { service, liveblocks, repository, createLegacyCanvas } = setup();
    const canvas = await createLegacyCanvas(alice, {});
    const roomId = liveblocksRoomId(alice.organizationId, canvas.id);
    const doc = new Doc();
    doc.getText().insert(0, 'keep remove');
    liveblocks.rooms.set(roomId, Uint8Array.from(encodeStateAsUpdate(doc)));
    await service.openYjs(alice, canvas.id);
    doc.getText().delete(4, 7);
    liveblocks.rooms.set(roomId, Uint8Array.from(encodeStateAsUpdate(doc)));
    doc.destroy();
    vi.spyOn(liveblocks, 'deleteRoom').mockRejectedValueOnce(
      new Error('Unavailable')
    );

    await expect(
      sweepLiveblocksRoom(repository, liveblocks, canvas)
    ).resolves.toMatchObject({
      status: 'remaining',
      recoveredBytes: expect.any(Number),
    });
    expect(await liveblocks.roomExists(roomId)).toBe(true);
    expect(repository.appendYjs).toHaveBeenCalledOnce();

    await expect(
      sweepLiveblocksRoom(repository, liveblocks, canvas)
    ).resolves.toEqual({
      status: 'deleted',
      recoveredBytes: 0,
    });
    expect(await liveblocks.roomExists(roomId)).toBe(false);
    expect(repository.appendYjs).toHaveBeenCalledOnce();
    const recovered = new Doc();
    for (const update of (await repository.readImportedYjsUpdates(canvas.id)) ??
      []) {
      applyUpdate(recovered, update);
    }
    expect(recovered.getText().toString()).toBe('keep');
    recovered.destroy();
  });

  it('skips a missing room without disconnecting it or writing an update', async () => {
    const { service, liveblocks, repository } = setup();
    const canvas = await service.create(alice, {});
    await expect(
      sweepLiveblocksRoom(repository, liveblocks, canvas)
    ).resolves.toEqual({
      status: 'missing',
    });
    expect(liveblocks.disconnectedRooms).toEqual([]);
    expect(liveblocks.deletedRooms).toEqual([]);
    expect(repository.appendYjs).not.toHaveBeenCalled();
  });

  it('keeps the room if the append fails', async () => {
    const { service, liveblocks, repository } = setup();
    const canvas = await service.create(alice, {});
    const roomId = liveblocksRoomId(alice.organizationId, canvas.id);
    const update = textUpdates(1).updates[0]!;
    liveblocks.rooms.set(roomId, update);
    const error = new Error('Append failed');
    repository.appendYjs.mockRejectedValueOnce(error);

    await expect(
      sweepLiveblocksRoom(repository, liveblocks, canvas)
    ).resolves.toEqual({
      status: 'remaining',
      recoveredBytes: 0,
      deltaBytes: update.byteLength,
      error,
    });
    expect(await liveblocks.exportYjs(roomId)).toEqual(update);
    expect(liveblocks.deletedRooms).toEqual([]);
  });

  it('reports an oversized delta and keeps the room', async () => {
    const { service, liveblocks, repository } = setup();
    const canvas = await service.create(alice, {});
    const roomId = liveblocksRoomId(alice.organizationId, canvas.id);
    const doc = new Doc();
    doc.getText().insert(0, 'x'.repeat(CANVAS_YJS_UPDATE_MAX_BYTES));
    const update = Uint8Array.from(encodeStateAsUpdate(doc));
    doc.destroy();
    liveblocks.rooms.set(roomId, update);

    await expect(
      sweepLiveblocksRoom(repository, liveblocks, canvas)
    ).resolves.toMatchObject({
      status: 'remaining',
      recoveredBytes: 0,
      deltaBytes: update.byteLength,
      error: { code: 'INVALID_YJS_UPDATE' },
    });
    expect(await liveblocks.exportYjs(roomId)).toBe(update);
    expect(repository.appendYjs).not.toHaveBeenCalled();
  });
});

describe.skipIf(!connectionString)('CanvasesService with Postgres', () => {
  const repository = new PrismaCanvasesRepository(prisma);
  const liveblocks = new FakeLiveblocksGateway();
  const service = new CanvasesService(
    repository,
    new PrismaRoomsRepository(prisma),
    new PrismaWorkspaceMembersRepository(prisma),
    liveblocks,
    new PrismaCanvasVersionsRepository(prisma)
  );
  const run = crypto.randomUUID();
  const users = { owner: `${run}-owner`, member: `${run}-member` };
  const scope = (userId: string): CanvasViewerScope => ({
    userId,
    organizationId: run,
    workspaceRole: 'member',
  });
  const owner = scope(users.owner);
  const member = scope(users.member);
  const roomId = `${run}-room`;
  const old = () => new Date(Date.now() - 6 * 60_000);

  const createLegacyCanvas = async () => {
    const canvas = await service.create(owner, {});
    await prisma.canvas.update({
      where: { id: canvas.id },
      data: { yjsImportedAt: null },
    });
    return canvas;
  };

  async function seedOldUpdates(
    canvasId: string,
    clientId: number,
    updates: Uint8Array<ArrayBuffer>[]
  ) {
    await prisma.canvasYjsUpdate.createMany({
      data: updates.map((update, index) => ({
        canvasId,
        clientId: BigInt(clientId),
        batchId: `batch-${index}`,
        update,
        createdAt: old(),
      })),
    });
    await prisma.canvas.update({
      where: { id: canvasId },
      data: {
        yjsUnfoldedBytes: {
          increment: updates.reduce(
            (bytes, update) => bytes + update.byteLength,
            0
          ),
        },
      },
    });
  }

  function readYjsStream(canvasId: string, after: string) {
    const query = queryFor({ kind: 'canvasYjs', canvasId, after }, owner);
    return prisma.$queryRawUnsafe<{ id: string; update: Uint8Array }[]>(
      query.sql,
      ...query.parameters
    );
  }

  it('sweeps into the live stream and skips the same export after compaction prunes its row', async () => {
    const canvas = await createLegacyCanvas();
    const roomId = liveblocksRoomId(owner.organizationId, canvas.id);
    const staleTab = new Doc();
    staleTab.getText().insert(0, 'original');
    liveblocks.rooms.set(
      roomId,
      Uint8Array.from(encodeStateAsUpdate(staleTab))
    );
    await service.openYjs(owner, canvas.id);

    staleTab.getText().insert(8, ' recovered');
    liveblocks.rooms.set(
      roomId,
      Uint8Array.from(encodeStateAsUpdate(staleTab))
    );
    staleTab.destroy();
    vi.spyOn(liveblocks, 'deleteRoom').mockRejectedValueOnce(
      new Error('Unavailable')
    );

    const result = await sweepLiveblocksRoom(repository, liveblocks, canvas);
    expect(result.status).toBe('remaining');
    const beforeFold = openedCheckpoint(
      await service.openYjs(owner, canvas.id)
    );
    const rows = await readYjsStream(canvas.id, beforeFold.yjsWatermark);
    expect(rows).toHaveLength(1);
    const reconstructed = new Doc();
    applyUpdate(
      reconstructed,
      Buffer.from(beforeFold.yjsState ?? '', 'base64')
    );
    for (const row of rows) applyUpdate(reconstructed, row.update);
    expect(reconstructed.getText().toString()).toBe('original recovered');
    reconstructed.destroy();

    await prisma.canvasYjsUpdate.updateMany({
      where: { canvasId: canvas.id },
      data: { createdAt: old() },
    });
    await repository.compactCanvasYjs(canvas.id, { atSizeLimit: true });
    await prisma.canvas.update({
      where: { id: canvas.id },
      data: { yjsPruneAfter: old() },
    });
    await repository.compactCanvasYjs(canvas.id);
    expect(await readYjsStream(canvas.id, '0')).toEqual([]);

    await expect(
      sweepLiveblocksRoom(repository, liveblocks, canvas)
    ).resolves.toEqual({
      status: 'deleted',
      recoveredBytes: 0,
    });
    expect(await readYjsStream(canvas.id, '0')).toEqual([]);
    expect(await liveblocks.roomExists(roomId)).toBe(false);
  });

  beforeAll(async () => {
    await prisma.user.createMany({
      data: Object.values(users).map((id) => ({
        id,
        name: id,
        email: `${id}@test.local`,
      })),
    });
    await prisma.organization.create({
      data: {
        id: run,
        name: 'Acme',
        slug: `acme-${run}`,
        createdAt: new Date(),
      },
    });
    await prisma.member.createMany({
      data: Object.values(users).map((userId) => ({
        userId,
        organizationId: run,
        role: 'member',
        createdAt: new Date(),
      })),
    });
    await prisma.room.create({
      data: {
        id: roomId,
        organizationId: run,
        name: 'design',
        members: {
          create: Object.values(users).map((userId) => ({ userId })),
        },
      },
    });
  });

  afterAll(async () => {
    await prisma.organization.deleteMany({ where: { id: run } });
    await prisma.user.deleteMany({
      where: { id: { in: Object.values(users) } },
    });
    await prisma.$disconnect();
  });

  it('exports and fences an existing room once across two simultaneous opens', async () => {
    const canvas = await createLegacyCanvas();
    const id = liveblocksRoomId(owner.organizationId, canvas.id);
    const update = textUpdates(1).updates[0]!;
    liveblocks.rooms.set(id, update);
    liveblocks.connectedRooms.add(id);
    liveblocks.storageDocuments.add(id);
    const auth = await service.liveblocksAuth(owner, canvas.id, {
      name: 'Owner',
    });
    expect(auth.enabled).toBe(true);

    let releaseExport = () => {};
    const release = new Promise<void>((resolve) => {
      releaseExport = resolve;
    });
    let markExportStarted = () => {};
    const started = new Promise<void>((resolve) => {
      markExportStarted = resolve;
    });
    const read = vi
      .spyOn(liveblocks, 'exportYjs')
      .mockImplementationOnce(async () => {
        markExportStarted();
        await release;
        return liveblocks.rooms.get(id) ?? null;
      });
    const first = service.openYjs(owner, canvas.id);
    try {
      await Promise.race([started, first]);
      expect(liveblocks.connectedRooms.has(id)).toBe(false);
      expect(liveblocks.storageDocuments.has(id)).toBe(false);
      expect(liveblocks.rooms.get(id)).toEqual(update);
      await expect(
        service.liveblocksAuth(owner, canvas.id, { name: 'Owner' })
      ).resolves.toEqual({ enabled: false });
      expect(
        liveblocks.grants.filter((grant) => grant.roomId === id)
      ).toHaveLength(1);
      await expect(service.openYjs(owner, canvas.id)).resolves.toEqual({
        importing: true,
      });
      expect(read).toHaveBeenCalledExactlyOnceWith(id);
    } finally {
      releaseExport();
      read.mockRestore();
      await first;
    }
    await expect(first).resolves.toEqual({
      yjsState: Buffer.from(update).toString('base64'),
      yjsWatermark: '0',
    });
    expect(liveblocks.disconnectedRooms.filter((room) => room === id)).toEqual([
      id,
    ]);
    expect(liveblocks.deletedRooms.filter((room) => room === id)).toEqual([id]);
    await expect(
      service.liveblocksAuth(owner, canvas.id, { name: 'Owner' })
    ).resolves.toEqual({ enabled: false });
    expect(await service.claimBootstrap(owner, canvas.id)).toMatchObject({
      claimed: false,
    });
  });

  it.each([false, true])(
    'imports a missing room with legacy seed set to %s',
    async (seeded) => {
      const canvas = await createLegacyCanvas();
      const snapshotJson = { root: { children: [] } };
      await prisma.canvas.update({
        where: { id: canvas.id },
        data: { seededAt: seeded ? old() : null, snapshotJson },
      });
      await expect(
        importLiveblocksRoom(repository, liveblocks, canvas)
      ).resolves.toBe(seeded ? 'reseeded' : 'empty');
      await expect(service.openYjs(owner, canvas.id)).resolves.toEqual({
        yjsState: null,
        yjsWatermark: '0',
      });
      expect(
        await prisma.canvas.findUniqueOrThrow({ where: { id: canvas.id } })
      ).toMatchObject({
        yjsImportedAt: expect.any(Date),
        yjsImportStartedAt: null,
        seededAt: null,
      });
      await expect(
        service.claimBootstrap(owner, canvas.id)
      ).resolves.toMatchObject({
        claimed: true,
        snapshotJson: JSON.stringify(snapshotJson),
      });
      expect(liveblocks.deletedRooms).not.toContain(
        liveblocksRoomId(owner.organizationId, canvas.id)
      );
    }
  );

  it('leaves a failed export unimported and retries after the claim expires', async () => {
    const canvas = await createLegacyCanvas();
    const read = vi
      .spyOn(liveblocks, 'exportYjs')
      .mockRejectedValueOnce(new Error('Unavailable'));
    try {
      await expect(service.openYjs(owner, canvas.id)).rejects.toThrow(
        'Unavailable'
      );
      expect(
        await prisma.canvas.findUniqueOrThrow({ where: { id: canvas.id } })
      ).toMatchObject({
        yjsImportedAt: null,
        yjsImportStartedAt: expect.any(Date),
      });
      await expect(service.openYjs(owner, canvas.id)).resolves.toEqual({
        importing: true,
      });
      await prisma.canvas.update({
        where: { id: canvas.id },
        data: { yjsImportStartedAt: old() },
      });
      await expect(service.openYjs(owner, canvas.id)).resolves.toEqual({
        yjsState: null,
        yjsWatermark: '0',
      });
      expect(read).toHaveBeenCalledTimes(2);
    } finally {
      read.mockRestore();
    }
  });

  it('opens new standalone and channel canvases without contacting Liveblocks', async () => {
    const exportYjs = vi.spyOn(liveblocks, 'exportYjs');
    try {
      for (const input of [{}, { roomId }]) {
        const canvas = await service.create(owner, input);
        await expect(service.openYjs(owner, canvas.id)).resolves.toEqual({
          yjsState: null,
          yjsWatermark: '0',
        });
        await expect(
          service.liveblocksAuth(owner, canvas.id, { name: 'Owner' })
        ).resolves.toEqual({ enabled: false });
      }
      expect(exportYjs).not.toHaveBeenCalled();
    } finally {
      exportYjs.mockRestore();
    }
  });

  it('imports a near-ceiling checkpoint when another writer holds the lock beyond five seconds', async () => {
    const canvas = await createLegacyCanvas();
    const local = new Doc();
    const remote = new Doc();
    const restored = new Doc();
    const localText = 'a'.repeat(1_440_000);
    const remoteText = 'b'.repeat(1_440_000);
    local.getText('local').insert(0, localText);
    remote.getText('remote').insert(0, remoteText);
    await prisma.canvas.update({
      where: { id: canvas.id },
      data: { yjsState: Uint8Array.from(encodeStateAsUpdate(local)) },
    });
    const room = liveblocksRoomId(owner.organizationId, canvas.id);
    liveblocks.rooms.set(room, Uint8Array.from(encodeStateAsUpdate(remote)));
    const held = gate();
    const release = gate();
    const blocker = prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`canvas-yjs:${canvas.id}`}, 0))`;
        held.open();
        await release.promise;
      },
      { timeout: 30_000 }
    );
    try {
      await Promise.race([held.promise, blocker]);
      const exported = gate();
      const read = vi
        .spyOn(liveblocks, 'exportYjs')
        .mockImplementationOnce(async () => {
          exported.open();
          return liveblocks.rooms.get(room) ?? null;
        });
      const opening = service.openYjs(owner, canvas.id);
      try {
        await Promise.race([exported.promise, opening]);
        await delay(6_500);
      } finally {
        release.open();
        await blocker;
        read.mockRestore();
      }
      const { yjsState } = openedCheckpoint(await opening);
      if (!yjsState) throw new Error('Missing merged checkpoint.');
      applyUpdate(restored, Buffer.from(yjsState, 'base64'));
      expect(restored.getText('local').toString()).toBe(localText);
      expect(restored.getText('remote').toString()).toBe(remoteText);
      expect(liveblocks.rooms.has(room)).toBe(false);
    } finally {
      release.open();
      local.destroy();
      remote.destroy();
      restored.destroy();
    }
  }, 30_000);

  it('rejects viewer appends and stores an editor batch once across retries', async () => {
    const canvas = await service.create(owner, {});
    await service.share(owner, {
      canvasId: canvas.id,
      userIds: [member.userId],
      role: 'viewer',
    });
    const { clientId, updates } = textUpdates(1);
    const [update] = updates;
    if (!update) throw new Error('Missing test update.');
    const input = {
      canvasId: canvas.id,
      clientId: clientId.toString(),
      batchId: 'batch',
      update: Buffer.from(update).toString('base64'),
    };
    const defer = vi.fn<(work: Promise<void>) => void>();
    await expect(service.appendYjs(member, input, defer)).rejects.toMatchObject(
      {
        code: 'FORBIDDEN',
      }
    );
    const where = { canvasId: canvas.id };
    expect(await prisma.canvasYjsUpdate.count({ where })).toBe(0);

    await Promise.all([
      service.appendYjs(owner, input, defer),
      service.appendYjs(owner, input, defer),
    ]);
    await Promise.all(defer.mock.calls.map(([work]) => work));
    expect(await prisma.canvasYjsUpdate.findMany({ where })).toMatchObject([
      { batchId: 'batch', clientId: BigInt(clientId) },
    ]);
    await expect(service.openYjs(member, canvas.id)).resolves.toEqual({
      yjsState: null,
      yjsWatermark: '0',
    });
  });

  it('preserves every update for an opening subscriber until the checkpoint has aged', async () => {
    const canvas = await service.create(owner, {});
    const { clientId, updates, text } = textUpdates(502);
    await seedOldUpdates(canvas.id, clientId, updates);
    const opening = openedCheckpoint(await service.openYjs(owner, canvas.id));
    const before = await readYjsStream(canvas.id, opening.yjsWatermark);
    const ids = before
      .map(({ id }) => id)
      .sort((a, b) => Number(BigInt(a) - BigInt(b)));
    await repository.compactCanvasYjs(canvas.id);

    const opened = openedCheckpoint(await service.openYjs(owner, canvas.id));
    expect(opened.yjsWatermark).toBe(ids[499]);
    if (!opened.yjsState) throw new Error('Missing compacted Yjs state.');
    const { yjsPruneAfter } = await prisma.canvas.findUniqueOrThrow({
      where: { id: canvas.id },
      select: { yjsPruneAfter: true },
    });
    expect(yjsPruneAfter?.getTime()).toBeGreaterThan(Date.now());
    const delayed = await readYjsStream(canvas.id, opening.yjsWatermark);
    expect(delayed).toHaveLength(502);
    expect(delayed.map(({ id }) => id)).toEqual(expect.arrayContaining(ids));
    const openingDoc = new Doc();
    for (const row of delayed) applyUpdate(openingDoc, row.update);
    expect(openingDoc.getText().toString()).toBe(text);
    openingDoc.destroy();

    await prisma.canvas.update({
      where: { id: canvas.id },
      data: { yjsPruneAfter: old() },
    });
    await repository.compactCanvasYjs(canvas.id);
    await repository.compactCanvasYjs(canvas.id);
    const tail = await readYjsStream(canvas.id, opening.yjsWatermark);
    expect(tail.map(({ id }) => id)).toEqual(
      expect.arrayContaining(ids.slice(500))
    );
    expect(tail).toHaveLength(2);

    const checkpoint = Buffer.from(opened.yjsState, 'base64');
    const reopenedDoc = new Doc();
    applyUpdate(reopenedDoc, checkpoint);
    for (const row of tail) applyUpdate(reopenedDoc, row.update);
    expect(reopenedDoc.getText().toString()).toBe(text);
    reopenedDoc.destroy();
    expect(
      await prisma.canvas.findUniqueOrThrow({
        where: { id: canvas.id },
        select: {
          yjsUnfoldedBytes: true,
          yjsCompactions: true,
          yjsPruneAfter: true,
        },
      })
    ).toEqual({
      yjsUnfoldedBytes: tail.reduce(
        (bytes, row) => bytes + row.update.byteLength,
        0
      ),
      yjsCompactions: 1,
      yjsPruneAfter: null,
    });
  });

  it.each([1, 11])(
    'recovers append capacity after a refusal with %i old updates',
    async (rowCount) => {
      const canvas = await service.create(owner, {});
      const doc = new Doc();
      doc.getText().insert(0, 'x'.repeat(240 * 1024));
      const update = encodeStateAsUpdate(doc);
      const input = {
        canvasId: canvas.id,
        clientId: doc.clientID.toString(),
        batchId: 'retry-at-cap',
        update: Buffer.from(update).toString('base64'),
      };
      if (rowCount === 1) {
        doc.getText().insert(0, 'y'.repeat(2_250_000));
        await prisma.canvas.update({
          where: { id: canvas.id },
          data: { yjsState: Uint8Array.from(encodeStateAsUpdate(doc)) },
        });
      }
      doc.destroy();
      await seedOldUpdates(
        canvas.id,
        Number(input.clientId),
        Array<Uint8Array<ArrayBuffer>>(rowCount).fill(Uint8Array.from(update))
      );
      const defer = vi.fn<(work: Promise<void>) => void>();

      await expect(
        service.appendYjs(owner, input, defer)
      ).rejects.toMatchObject({
        code: 'CANVAS_YJS_SIZE_LIMIT',
      });
      await Promise.all(defer.mock.calls.map(([work]) => work));
      const checkpoint = openedCheckpoint(
        await service.openYjs(owner, canvas.id)
      );
      expect(BigInt(checkpoint.yjsWatermark)).toBeGreaterThan(0n);

      defer.mockClear();
      await expect(
        service.appendYjs(owner, input, defer)
      ).resolves.toBeUndefined();
      await Promise.all(defer.mock.calls.map(([work]) => work));
      expect(
        await prisma.canvasYjsUpdate.count({
          where: { canvasId: canvas.id, batchId: input.batchId },
        })
      ).toBe(1);
    }
  );

  it('folds no more than one MiB of update rows in one run', async () => {
    const canvas = await service.create(owner, {});
    const doc = new Doc();
    doc.getText().insert(0, 'x'.repeat(200 * 1024));
    const large = Uint8Array.from(encodeStateAsUpdate(doc));
    const clientId = doc.clientID;
    doc.destroy();
    await seedOldUpdates(
      canvas.id,
      clientId,
      Array<Uint8Array<ArrayBuffer>>(6).fill(large)
    );
    const rows = await prisma.canvasYjsUpdate.findMany({
      where: { canvasId: canvas.id },
      orderBy: { id: 'asc' },
      select: { id: true },
      take: 6,
    });
    await repository.compactCanvasYjs(canvas.id);
    expect(
      openedCheckpoint(await service.openYjs(owner, canvas.id)).yjsWatermark
    ).toBe(rows[4]?.id.toString());
  });

  it('accepts only one concurrent append at the stored size ceiling and honors its retry', async () => {
    const canvas = await service.create(owner, {});
    const ceiling = 2_900_000;
    const {
      clientId,
      updates: [update],
    } = textUpdates(1);
    if (!update) throw new Error('Missing test update.');
    const yjsState = Buffer.alloc(ceiling - update.byteLength);
    await prisma.canvas.update({
      where: { id: canvas.id },
      data: { yjsState },
    });
    const batches = ['one', 'two'].map((batchId) => ({
      canvasId: canvas.id,
      clientId: BigInt(clientId),
      batchId,
      update,
    }));
    const results = await Promise.allSettled(
      batches.map((batch) => repository.appendYjs(batch))
    );
    const [accepted] = await prisma.canvasYjsUpdate.findMany({
      where: { canvasId: canvas.id },
    });
    expect(accepted).toBeDefined();
    expect(results).toEqual(
      expect.arrayContaining([
        { status: 'fulfilled', value: undefined },
        {
          status: 'rejected',
          reason: expect.objectContaining({ code: 'CANVAS_YJS_SIZE_LIMIT' }),
        },
      ])
    );
    const retry = batches.find(({ batchId }) => batchId === accepted?.batchId);
    if (!retry) throw new Error('Missing accepted batch.');
    await expect(repository.appendYjs(retry)).resolves.toBeUndefined();
    expect(
      await prisma.canvasYjsUpdate.count({ where: { canvasId: canvas.id } })
    ).toBe(1);
    expect(
      Buffer.byteLength(JSON.stringify(await service.openYjs(owner, canvas.id)))
    ).toBeLessThan(4_000_000);
  });

  it('keeps the watermark fixed when a higher update id commits before a lower one', async () => {
    const canvas = await service.create(owner, {});
    const { clientId, updates } = textUpdates(2);
    const [fill, next] = updates;
    if (!fill || !next) throw new Error('Missing test updates.');
    const { yjsWatermark } = openedCheckpoint(
      await service.openYjs(owner, canvas.id)
    );
    let announceInsert: (id: bigint) => void = () => {};
    const inserted = new Promise<bigint>((resolve) => {
      announceInsert = resolve;
    });
    let releaseAppend: () => void = () => {};
    const released = new Promise<void>((resolve) => {
      releaseAppend = resolve;
    });
    function holdAfterInsert<T>(
      work: (tx: Prisma.TransactionClient) => Promise<T>
    ) {
      return prisma.$transaction(
        (tx) => {
          const execute = async (
            query: TemplateStringsArray | Prisma.Sql,
            ...values: unknown[]
          ) => {
            const result = await tx.$executeRaw(query, ...values);
            if (
              Array.isArray(query) &&
              query[0]?.includes('INSERT INTO "CanvasYjsUpdate"')
            ) {
              const row = await tx.canvasYjsUpdate.findUniqueOrThrow({
                where: {
                  canvasId_batchId: { canvasId: canvas.id, batchId: 'lower' },
                },
                select: { id: true },
              });
              announceInsert(row.id);
              await released;
            }
            return result;
          };
          return work(
            new Proxy(tx, {
              get(target, property, receiver) {
                if (property === '$executeRaw') return execute;
                return Reflect.get(target, property, receiver);
              },
            })
          );
        },
        { timeout: 15_000 }
      );
    }
    const heldRepository = new PrismaCanvasesRepository(
      new Proxy(prisma, {
        get(target, property, receiver) {
          if (property === '$transaction') return holdAfterInsert;
          return Reflect.get(target, property, receiver);
        },
      })
    );
    const openAppend = heldRepository.appendYjs({
      canvasId: canvas.id,
      clientId: BigInt(clientId),
      batchId: 'lower',
      update: fill,
    });

    let higherId: string;
    try {
      const low = await Promise.race([
        inserted,
        openAppend.then(() => {
          throw new Error('The lower append committed before its release.');
        }),
      ]);
      await seedOldUpdates(
        canvas.id,
        clientId,
        Array<Uint8Array<ArrayBuffer>>(501).fill(fill)
      );
      await repository.appendYjs({
        canvasId: canvas.id,
        clientId: BigInt(clientId),
        batchId: 'higher',
        update: next,
      });
      const high = await prisma.canvasYjsUpdate.findUniqueOrThrow({
        where: { canvasId_batchId: { canvasId: canvas.id, batchId: 'higher' } },
      });
      higherId = high.id.toString();
      expect(high.id).toBeGreaterThan(low);
      await repository.compactCanvasYjs(canvas.id);
      expect(
        openedCheckpoint(await service.openYjs(owner, canvas.id)).yjsWatermark
      ).toBe(yjsWatermark);
      const ids = (await readYjsStream(canvas.id, yjsWatermark)).map(
        ({ id }) => id
      );
      expect(ids).toContain(higherId);
      expect(ids).not.toContain(low.toString());
    } finally {
      releaseAppend();
      await openAppend;
    }

    expect(
      (await readYjsStream(canvas.id, yjsWatermark)).map(({ id }) => id)
    ).toEqual(expect.arrayContaining([(await inserted).toString(), higherId]));
    await prisma.canvasYjsUpdate.update({
      where: { id: await inserted },
      data: { createdAt: old() },
    });
    await repository.compactCanvasYjs(canvas.id);
    expect(
      BigInt(
        openedCheckpoint(await service.openYjs(owner, canvas.id)).yjsWatermark
      )
    ).toBeGreaterThan(await inserted);
  }, 25_000);

  it('sets awareness ownership and edit access, expires stale rows, and clears only the owner', async () => {
    const canvas = await service.create(owner, {});
    await service.share(owner, {
      canvasId: canvas.id,
      userIds: [member.userId],
      role: 'viewer',
    });
    const input = {
      canvasId: canvas.id,
      clientId: '4294967295',
      update: awarenessUpdateOf(0xffff_ffff),
    };
    await service.setAwareness(owner, input, 'Owner');
    await prisma.canvasAwareness.updateMany({
      where: { canvasId: canvas.id },
      data: { seenAt: new Date(Date.now() - 61_000) },
    });
    const forged = { ...input, userId: owner.userId, canWrite: true };
    await service.setAwareness(member, forged, 'Member');
    await service.clearAwareness(owner, input);
    expect(
      await prisma.canvasAwareness.findMany({ where: { canvasId: canvas.id } })
    ).toMatchObject([
      { clientId: 4294967295n, userId: member.userId, canWrite: false },
    ]);
    await expect(
      service.setAwareness(owner, input, 'Owner')
    ).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await service.clearAwareness(member, input);
    expect(
      await prisma.canvasAwareness.count({ where: { canvasId: canvas.id } })
    ).toBe(0);
  });

  it('limits each user to eight live tabs even when tabs join concurrently', async () => {
    const canvas = await service.create(owner, {});
    await service.share(owner, {
      canvasId: canvas.id,
      userIds: [member.userId],
      role: 'viewer',
    });
    const input = (clientId: number) => ({
      canvasId: canvas.id,
      clientId: clientId.toString(),
      update: awarenessUpdateOf(clientId),
    });
    const where = { canvasId: canvas.id, userId: owner.userId };
    for (let id = 1; id <= 7; id++)
      await service.setAwareness(owner, input(id), 'Owner');
    const results = await Promise.allSettled(
      [8, 9].map((id) => service.setAwareness(owner, input(id), 'Owner'))
    );
    expect(results).toEqual(
      expect.arrayContaining([
        { status: 'fulfilled', value: undefined },
        {
          status: 'rejected',
          reason: expect.objectContaining({ code: 'CANVAS_AWARENESS_LIMIT' }),
        },
      ])
    );
    expect(await prisma.canvasAwareness.count({ where })).toBe(8);
    await expect(
      service.setAwareness(owner, input(1), 'Owner')
    ).resolves.toBeUndefined();
    await expect(
      service.setAwareness(member, input(10), 'Member')
    ).resolves.toBeUndefined();
    await prisma.canvasAwareness.updateMany({
      where: { ...where, clientId: 1n },
      data: { seenAt: new Date(Date.now() - 61_000) },
    });
    await expect(
      service.setAwareness(owner, input(11), 'Owner')
    ).resolves.toBeUndefined();
    expect(await prisma.canvasAwareness.count({ where })).toBe(8);
  });

  it('gives two people creating channel canvases at once a canvas each', async () => {
    const [a, b] = await Promise.all([
      service.create(owner, { roomId }),
      service.create(member, { roomId }),
    ]);
    expect(a.id).not.toBe(b.id);
    expect(
      (await service.listRoomCanvases(owner, roomId)).map((c) => c.id)
    ).toEqual(expect.arrayContaining([a.id, b.id]));
  });

  it('filters workspace canvas lists by room visibility, membership, and scope', async () => {
    const roomCases = [
      {
        name: 'public-list',
        kind: 'CHANNEL',
        visibility: 'PUBLIC',
        joined: false,
        readable: true,
      },
      {
        name: 'private-list',
        kind: 'CHANNEL',
        visibility: 'PRIVATE',
        joined: true,
        readable: true,
      },
      {
        name: 'hidden-private-list',
        kind: 'CHANNEL',
        visibility: 'PRIVATE',
        joined: false,
        readable: false,
      },
      {
        name: 'dm-list',
        kind: 'DM',
        visibility: 'PRIVATE',
        joined: true,
        readable: true,
      },
      {
        name: 'hidden-dm-list',
        kind: 'DM',
        visibility: 'PRIVATE',
        joined: false,
        readable: false,
      },
      {
        name: 'archived-list',
        kind: 'CHANNEL',
        visibility: 'PUBLIC',
        joined: true,
        readable: true,
      },
    ] as const;
    const entries = await Promise.all(
      roomCases.map(async ({ name, kind, visibility, joined, readable }) => {
        const room = await prisma.room.create({
          data: {
            name,
            kind,
            visibility,
            organizationId: run,
            archivedAt: name === 'archived-list' ? new Date() : null,
            members: { create: joined ? [{ userId: users.member }] : [] },
          },
        });
        const canvas = await prisma.canvas.create({
          data: {
            title: name,
            roomId: room.id,
            organizationId: run,
            createdById: users.owner,
          },
        });
        return { name, id: canvas.id, readable };
      })
    );
    const shared = await service.create(owner, {});
    await service.share(owner, {
      canvasId: shared.id,
      userIds: [users.member],
      role: 'viewer',
    });
    const unshared = await service.create(owner, {});
    const fixtureIds = new Set([
      ...entries.map(({ id }) => id),
      shared.id,
      unshared.id,
    ]);
    const readableIds = entries
      .filter(({ readable }) => readable)
      .map(({ id }) => id);

    const [all, channels, standalone] = await Promise.all([
      service.list(member, 'all'),
      service.list(member, 'channel'),
      service.list(member, 'shared'),
    ]);

    for (const [canvases, ids] of [
      [all, [...readableIds, shared.id]],
      [channels, readableIds],
      [standalone, [shared.id]],
    ] as const) {
      expect(
        canvases
          .map(({ id }) => id)
          .filter((id) => fixtureIds.has(id))
          .sort()
      ).toEqual([...ids].sort());
    }
    expect(
      channels.find(({ title }) => title === 'archived-list')?.access.edit
    ).toBe(false);
    expect(channels.find(({ title }) => title === 'dm-list')?.access.edit).toBe(
      true
    );
  });

  it('keeps the last editor when two editors demote each other at once', async () => {
    const canvas = await service.create(owner, {});
    await service.share(owner, {
      canvasId: canvas.id,
      userIds: [users.member],
      role: 'editor',
    });

    const results = await Promise.allSettled([
      service.updateMemberRole(owner, {
        canvasId: canvas.id,
        userId: users.member,
        role: 'viewer',
      }),
      service.updateMemberRole(member, {
        canvasId: canvas.id,
        userId: users.owner,
        role: 'viewer',
      }),
    ]);

    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(
      await prisma.canvasMember.count({
        where: { canvasId: canvas.id, role: 'EDITOR' },
      })
    ).toBe(1);
  });

  it('persists one seed across concurrent editors and accepts a retry of the winning batch', async () => {
    const canvas = await service.create(owner, { roomId });
    await prisma.canvas.update({
      where: { id: canvas.id },
      data: { initialMarkdown: '# Draft' },
    });

    const claims = await Promise.all([
      service.claimBootstrap(owner, canvas.id),
      service.claimBootstrap(member, canvas.id),
    ]);

    expect(claims).toEqual(
      Array(2).fill({
        claimed: true,
        snapshotJson: null,
        initialMarkdown: '# Draft',
      })
    );
    const batches = [owner, member].map((viewer) => {
      const { clientId, updates } = textUpdates(1);
      const input: AppendCanvasYjsInput = {
        canvasId: canvas.id,
        batchId: viewer.userId,
        clientId: clientId.toString(),
        seed: true,
        update: Buffer.from(updates[0]!).toString('base64'),
      };
      return {
        viewer,
        input,
      };
    });
    const defer = vi.fn<(work: Promise<void>) => void>();
    const results = await Promise.allSettled(
      batches.map(({ viewer, input }) =>
        service.appendYjs(viewer, input, defer)
      )
    );
    expect(
      results.filter((result) => result.status === 'rejected')
    ).toMatchObject([{ reason: { code: 'already_seeded' } }]);
    const [stored] = await prisma.canvasYjsUpdate.findMany({
      where: { canvasId: canvas.id },
    });
    const winner = batches.find(
      ({ input }) => input.batchId === stored?.batchId
    );
    if (!winner) throw new Error('Missing winning seed batch.');
    await expect(
      service.appendYjs(winner.viewer, winner.input, defer)
    ).resolves.toBeUndefined();
    await Promise.all(defer.mock.calls.map(([work]) => work));
    expect(
      await prisma.canvasYjsUpdate.count({ where: { canvasId: canvas.id } })
    ).toBe(1);
    expect((await service.claimBootstrap(owner, canvas.id)).claimed).toBe(
      false
    );
  });

  it('writes a snapshot once per content hash', async () => {
    const canvas = await service.create(owner, {});
    const snapshot = {
      canvasId: canvas.id,
      snapshotJson: { root: { children: [] } },
      markdown: 'Hello',
      contentHash: 'c'.repeat(64),
    };

    const first = await service.saveSnapshot(owner, snapshot);
    const second = await service.saveSnapshot(owner, snapshot);

    expect([first.saved, second.saved]).toEqual([true, false]);
    expect(second.updatedAt).toEqual(first.updatedAt);
    expect(
      await prisma.canvas.findUnique({
        where: { id: canvas.id },
        select: { markdown: true, contentHash: true, updatedById: true },
      })
    ).toEqual({
      markdown: 'Hello',
      contentHash: 'c'.repeat(64),
      updatedById: users.owner,
    });
  });

  it('hides an embedded private channel message from someone outside it', async () => {
    const privateRoom = await prisma.room.create({
      data: {
        organizationId: run,
        name: 'ops',
        visibility: 'PRIVATE',
        members: { create: { userId: users.owner } },
      },
    });
    const message = await prisma.message.create({
      data: {
        roomId: privateRoom.id,
        authorId: users.owner,
        clientId: crypto.randomUUID(),
        body: 'launch codes',
      },
    });
    const canvas = await service.create(owner, {});
    await service.share(owner, {
      canvasId: canvas.id,
      userIds: [users.member],
      role: 'viewer',
    });
    const input = { canvasId: canvas.id, messageIds: [message.id] };

    expect(await service.embeddedMessages(member, input)).toEqual([
      { messageId: message.id, status: 'inaccessible' },
    ]);
    expect(await service.embeddedMessages(owner, input)).toMatchObject([
      {
        status: 'ok',
        message: { body: 'launch codes', room: { name: 'ops' } },
      },
    ]);

    await prisma.message.update({
      where: { id: message.id },
      data: { deletedAt: new Date(), body: '' },
    });
    expect(await service.embeddedMessages(owner, input)).toEqual([
      { messageId: message.id, status: 'deleted' },
    ]);
  });

  it('removes canvases and their shares with their channel', async () => {
    const canvas = await service.create(owner, { roomId });
    await prisma.room.delete({ where: { id: roomId } });
    expect(
      await prisma.canvas.findUnique({ where: { id: canvas.id } })
    ).toBeNull();
  });
});
