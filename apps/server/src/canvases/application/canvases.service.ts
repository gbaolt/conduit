import { createHash } from 'node:crypto';

import {
  type AppendCanvasYjsInput,
  canCanvas,
  CANVAS_UNTITLED,
  CANVAS_YJS_UPDATE_MAX_BYTES,
  type CanvasAccess,
  type CanvasAction,
  CanvasAwarenessStateSchema,
  type CanvasLinkCardResult,
  type CanvasRole,
  type CanvasScope,
  checkCanvas,
  type ClearCanvasAwarenessInput,
  type CreateCanvasInput,
  cursorColorOf,
  type EmbeddedMessage,
  type OpenCanvasYjsResult,
  type PolicyCanvas,
  type PolicyChannel,
  type SaveCanvasSnapshotInput,
  type SetCanvasAwarenessInput,
  type ShareCanvasInput,
  type UpdateCanvasInput,
  type WorkspaceRole,
} from '@conduit/contract';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { createDecoder, readVarString, readVarUint } from 'lib0/decoding';
import {
  createEncoder,
  toUint8Array,
  writeVarString,
  writeVarUint,
} from 'lib0/encoding';
import { decodeUpdate } from 'yjs';

import { canvasError } from '@/canvases/domain/canvas-errors';
import { canvasExcerpt } from '@/canvases/domain/canvas-excerpt';
import {
  autoVersionDue,
  type CanvasVersionContent,
  CanvasVersionsRepository,
} from '@/canvases/domain/canvas-versions.repository';
import {
  CanvasesRepository,
  type CanvasPolicyFields,
  type CanvasSeed,
  type StoredCanvas,
  type StoredCanvasDocument,
} from '@/canvases/domain/canvases.repository';
import {
  type LiveblocksPermission,
  LiveblocksPort,
  liveblocksRoomId,
} from '@/canvases/domain/liveblocks.port';
import { RoomsRepository } from '@/rooms/domain/rooms.repository';
import { DomainError } from '@/shared/domain/domain-error';
import { WorkspaceMembersRepository } from '@/workspaces/domain/workspace-members.repository';

import { importLiveblocksRoom } from './import-liveblocks-room';

export type CanvasViewerScope = {
  userId: string;
  organizationId: string;
  workspaceRole: WorkspaceRole;
};

type Defer = (work: Promise<void>) => void;

/** The hash the editor sends with a snapshot: SHA-256 of its JSON, as hex. */
export function contentHashOf(snapshotJson: Record<string, unknown>) {
  return createHash('sha256')
    .update(JSON.stringify(snapshotJson))
    .digest('hex');
}

// Liveblocks rejects passing both room:read and room:write; room:write implies read and presence.
const READ: LiveblocksPermission[] = ['room:read', 'room:presence:write'];
const WRITE: LiveblocksPermission[] = ['room:write'];

@Injectable()
export class CanvasesService {
  private readonly logger = new Logger(CanvasesService.name);

  constructor(
    @Inject(CanvasesRepository) private readonly canvases: CanvasesRepository,
    @Inject(RoomsRepository) private readonly rooms: RoomsRepository,
    @Inject(WorkspaceMembersRepository)
    private readonly workspaceMembers: WorkspaceMembersRepository,
    @Inject(LiveblocksPort) private readonly liveblocks: LiveblocksPort,
    @Inject(CanvasVersionsRepository)
    private readonly versions: CanvasVersionsRepository
  ) {}

  private policyCanvas(
    canvas: Pick<CanvasPolicyFields, 'createdById' | 'viewerRole'>,
    room: PolicyChannel | null
  ): PolicyCanvas {
    return {
      createdById: canvas.createdById,
      channel: room,
      membership: canvas.viewerRole && { role: canvas.viewerRole },
    };
  }

  private authorizedCanvas<T extends CanvasPolicyFields>(
    viewer: CanvasViewerScope,
    stored: T | null,
    action: CanvasAction
  ) {
    if (!stored || (stored.roomId && !stored.roomPolicy)) {
      throw canvasError('NOT_FOUND');
    }
    const { roomPolicy: room, ...canvas } = stored;
    const denial = checkCanvas(action, viewer, this.policyCanvas(canvas, room));
    if (denial) throw canvasError(denial);
    return { canvas, room };
  }

  private withAccess<T extends StoredCanvas>(
    viewer: CanvasViewerScope,
    canvas: T,
    room: PolicyChannel | null
  ) {
    const policy = this.policyCanvas(canvas, room);
    const can = (action: CanvasAction) => canCanvas(action, viewer, policy);
    const access: CanvasAccess = {
      edit: can('edit'),
      comment: can('comment'),
      manageSharing: can('manageSharing'),
      delete: can('delete'),
    };
    // The contract's output schema drops `viewerRole`, and `snapshotJson` where it is not asked for.
    return { ...canvas, access };
  }

  /** The canvas and its channel, when the viewer may take `action` on it. Refuses with `NOT_FOUND` when they cannot read it. */
  async load(
    viewer: CanvasViewerScope,
    canvasId: string,
    action: CanvasAction
  ) {
    const canvas = await this.canvases.findMeta(viewer, canvasId);
    return this.authorizedCanvas(viewer, canvas, action);
  }

  /** A room the viewer can read, or `NOT_FOUND`. */
  private async readableRoom(viewer: CanvasViewerScope, roomId: string) {
    const room = await this.rooms.find(viewer, roomId);
    if (
      !room ||
      !canCanvas('view', viewer, {
        createdById: null,
        channel: room,
        membership: null,
      })
    ) {
      throw canvasError('NOT_FOUND');
    }
    return room;
  }

  async listRoomCanvases(viewer: CanvasViewerScope, roomId: string) {
    const room = await this.readableRoom(viewer, roomId);
    const canvases = await this.canvases.listInChannel(viewer, roomId);
    return canvases.map((canvas) => this.withAccess(viewer, canvas, room));
  }

  private viewDocument(
    viewer: CanvasViewerScope,
    document: StoredCanvasDocument | null
  ) {
    const { canvas, room } = this.authorizedCanvas(viewer, document, 'view');
    return this.withAccess(viewer, canvas, room);
  }

  async get(viewer: CanvasViewerScope, canvasId: string) {
    return this.viewDocument(
      viewer,
      await this.canvases.findDocument(viewer, canvasId)
    );
  }

  async openYjs(
    viewer: CanvasViewerScope,
    canvasId: string,
    defer?: Defer
  ): Promise<OpenCanvasYjsResult> {
    let { canvas } = this.authorizedCanvas(
      viewer,
      await this.canvases.findYjsCheckpoint(viewer, canvasId),
      'view'
    );
    if (!canvas.yjsImportedAt || canvas.yjsImportStartedAt) {
      const result = await importLiveblocksRoom(
        this.canvases,
        this.liveblocks,
        canvas
      );
      if (result === 'importing') return { importing: true };
      ({ canvas } = this.authorizedCanvas(
        viewer,
        await this.canvases.findYjsCheckpoint(viewer, canvasId),
        'view'
      ));
    }
    defer?.(
      this.canvases.sweepYjsPrunes().catch((error: unknown) => {
        this.logger.warn(`Could not sweep folded Yjs updates: ${error}`);
      })
    );
    return {
      yjsState:
        canvas.yjsState && Buffer.from(canvas.yjsState).toString('base64'),
      yjsWatermark: canvas.yjsWatermark.toString(),
    };
  }

  async appendYjs(
    viewer: CanvasViewerScope,
    input: AppendCanvasYjsInput,
    defer: Defer
  ) {
    this.authorizedCanvas(
      viewer,
      await this.canvases.findAppendAccess(viewer, input.canvasId),
      'edit'
    );
    const update = Buffer.from(input.update, 'base64');
    if (update.byteLength > CANVAS_YJS_UPDATE_MAX_BYTES) {
      throw canvasError('INVALID_YJS_UPDATE');
    }
    try {
      decodeUpdate(update);
    } catch {
      throw canvasError('INVALID_YJS_UPDATE');
    }
    const refusal = await this.canvases
      .appendYjs({ ...input, clientId: BigInt(input.clientId), update })
      .catch((error: unknown) => {
        if (
          error instanceof DomainError &&
          error.code === 'CANVAS_YJS_SIZE_LIMIT'
        ) {
          return error;
        }
        throw error;
      });
    defer(
      this.canvases
        .compactCanvasYjs(input.canvasId, { atSizeLimit: Boolean(refusal) })
        .catch((error: unknown) => {
          this.logger.warn(
            `Could not compact Yjs updates for ${input.canvasId}: ${error}`
          );
        })
    );
    if (refusal) throw refusal;
  }

  async setAwareness(
    viewer: CanvasViewerScope,
    input: SetCanvasAwarenessInput,
    name: string
  ) {
    const { canvas, room } = await this.load(viewer, input.canvasId, 'view');
    const bytes = Buffer.from(input.update, 'base64');
    const clientId = Number(input.clientId);
    const encoder = createEncoder();
    try {
      const decoder = createDecoder(bytes);
      if (readVarUint(decoder) !== 1 || readVarUint(decoder) !== clientId) {
        throw canvasError('INVALID_CANVAS_AWARENESS');
      }
      const clock = readVarUint(decoder);
      const state = CanvasAwarenessStateSchema.parse(
        JSON.parse(readVarString(decoder))
      );
      if (!Number.isSafeInteger(clock) || decoder.pos !== bytes.byteLength) {
        throw canvasError('INVALID_CANVAS_AWARENESS');
      }
      writeVarUint(encoder, 1);
      writeVarUint(encoder, clientId);
      writeVarUint(encoder, clock);
      writeVarString(
        encoder,
        JSON.stringify(
          state && { ...state, name, color: cursorColorOf(viewer.userId) }
        )
      );
    } catch {
      throw canvasError('INVALID_CANVAS_AWARENESS');
    }
    await this.canvases.setAwareness({
      canvasId: input.canvasId,
      clientId: BigInt(clientId),
      userId: viewer.userId,
      canWrite: canCanvas('edit', viewer, this.policyCanvas(canvas, room)),
      update: toUint8Array(encoder),
    });
  }

  async clearAwareness(
    viewer: CanvasViewerScope,
    input: ClearCanvasAwarenessInput
  ) {
    await this.load(viewer, input.canvasId, 'view');
    await this.canvases.clearAwareness({
      canvasId: input.canvasId,
      clientId: BigInt(input.clientId),
      userId: viewer.userId,
    });
  }

  async list(viewer: CanvasViewerScope, scope: CanvasScope) {
    const canvases = await this.canvases.list(viewer, scope);
    return canvases.flatMap(({ roomPolicy, ...canvas }) => {
      if (
        (canvas.roomId && !roomPolicy) ||
        !canCanvas('view', viewer, this.policyCanvas(canvas, roomPolicy))
      ) {
        return [];
      }
      return [this.withAccess(viewer, canvas, roomPolicy)];
    });
  }

  async create(viewer: CanvasViewerScope, input: CreateCanvasInput) {
    const {
      title,
      roomId,
      sourceMessageIds = [],
      versionTrigger,
      ...content
    } = input;
    const seed: CanvasSeed = {
      ...content,
      contentHash: content.snapshotJson && contentHashOf(content.snapshotJson),
    };
    await this.assertReadableMessages(viewer, [
      ...(content.sourceThreadId ? [content.sourceThreadId] : []),
      ...sourceMessageIds,
    ]);

    let document: StoredCanvasDocument;
    if (!roomId) {
      document = await this.canvases.createStandalone(
        viewer,
        title || CANVAS_UNTITLED,
        seed
      );
    } else {
      const room = await this.readableRoom(viewer, roomId);
      const denial = checkCanvas('edit', viewer, {
        createdById: viewer.userId,
        channel: room,
        membership: null,
      });
      if (denial) throw canvasError(denial);
      document = await this.canvases.createInChannel(
        viewer,
        room.id,
        title || CANVAS_UNTITLED,
        seed
      );
    }

    if (versionTrigger && seed.snapshotJson && seed.contentHash) {
      await this.versions
        .create({
          canvasId: document.id,
          organizationId: viewer.organizationId,
          // An AI draft has no author; the history shows it as "AI draft".
          authorId: null,
          label: null,
          trigger: versionTrigger,
          snapshotJson: seed.snapshotJson,
          markdown: seed.markdown ?? '',
          contentHash: seed.contentHash,
        })
        .catch((error: unknown) => {
          // The canvas is already created, so a missing first version must not make the client create it twice.
          this.logger.warn(
            `Could not record version 1 of ${document.id}: ${error}`
          );
        });
    }
    return this.viewDocument(viewer, document);
  }

  /** Refuses with `NOT_FOUND` unless every message exists in the workspace, in a room the viewer reads. */
  private async assertReadableMessages(
    viewer: CanvasViewerScope,
    messageIds: string[]
  ) {
    if (messageIds.length === 0) return;
    const ids = [...new Set(messageIds)];
    const [roomIds, found] = await Promise.all([
      this.rooms.accessibleRoomIds(viewer),
      this.canvases.findMessages(viewer.organizationId, ids),
    ]);
    const readable = new Set(roomIds);
    if (
      found.length !== ids.length ||
      found.some(({ message }) => !readable.has(message.room.id))
    ) {
      throw canvasError('NOT_FOUND');
    }
  }

  async update(viewer: CanvasViewerScope, input: UpdateCanvasInput) {
    const { canvasId, ...patch } = input;
    await this.load(viewer, canvasId, 'edit');
    if (patch.title !== undefined) patch.title = patch.title || CANVAS_UNTITLED;
    const document = await this.canvases.update(viewer, canvasId, patch);
    if (!document) throw canvasError('NOT_FOUND');
    if (patch.snapshotJson) {
      await this.checkpoint(viewer, canvasId, {
        snapshotJson: patch.snapshotJson,
        markdown: patch.markdown ?? '',
        contentHash: contentHashOf(patch.snapshotJson),
      });
    }
    return this.viewDocument(viewer, document);
  }

  /** Records an autosave version when the content changed and the last version is 5 minutes old. */
  private async checkpoint(
    viewer: CanvasViewerScope,
    canvasId: string,
    content: CanvasVersionContent
  ) {
    const now = new Date();
    // The edit is already saved, so a failed checkpoint must not report the save as failed.
    await this.versions
      .createIfDue(
        {
          ...content,
          canvasId,
          organizationId: viewer.organizationId,
          authorId: viewer.userId,
          label: null,
          trigger: 'auto',
        },
        (latest) => autoVersionDue(latest, content.contentHash, now)
      )
      .catch((error: unknown) => {
        this.logger.warn(`Could not checkpoint canvas ${canvasId}: ${error}`);
      });
  }

  async delete(viewer: CanvasViewerScope, canvasId: string) {
    await this.load(viewer, canvasId, 'delete');
    await this.canvases.softDelete(canvasId);
    const roomId = liveblocksRoomId(viewer.organizationId, canvasId);
    // Postgres already refuses the canvas, so a room left behind holds content nobody can open.
    await this.liveblocks.deleteRoom(roomId).catch((error: unknown) => {
      this.logger.warn(`Could not delete Liveblocks room ${roomId}: ${error}`);
    });
  }

  /** A token for the canvas's room alone: write access for editors, read and cursors for everyone else. */
  async liveblocksAuth(
    viewer: CanvasViewerScope,
    canvasId: string,
    user: { name: string; image?: string | null }
  ) {
    const { canvas, room } = await this.load(viewer, canvasId, 'view');
    if (
      !this.liveblocks.enabled ||
      canvas.yjsImportStartedAt ||
      canvas.yjsImportedAt
    ) {
      return { enabled: false as const };
    }
    const canEdit = canCanvas('edit', viewer, this.policyCanvas(canvas, room));
    const roomId = liveblocksRoomId(viewer.organizationId, canvasId);
    const color = cursorColorOf(viewer.userId);
    const token = await this.liveblocks.authorize(
      viewer.userId,
      { name: user.name, image: user.image ?? null, color },
      roomId,
      canEdit ? WRITE : READ
    );
    const { canvas: current } = await this.load(viewer, canvasId, 'view');
    if (current.yjsImportStartedAt || current.yjsImportedAt) {
      return { enabled: false as const };
    }
    return { enabled: true as const, token, roomId, color };
  }

  async claimBootstrap(viewer: CanvasViewerScope, canvasId: string) {
    const { canvas, room } = await this.load(viewer, canvasId, 'view');
    const unclaimed = {
      claimed: false,
      snapshotJson: null,
      initialMarkdown: null,
    };
    if (!canCanvas('edit', viewer, this.policyCanvas(canvas, room))) {
      return unclaimed;
    }
    const seed = await this.canvases.claimBootstrap(canvasId);
    return seed ? { claimed: true, ...seed } : unclaimed;
  }

  async saveSnapshot(
    viewer: CanvasViewerScope,
    input: SaveCanvasSnapshotInput
  ) {
    const { canvasId, ...snapshot } = input;
    await this.load(viewer, canvasId, 'edit');
    const saved = await this.canvases.saveSnapshot(viewer, canvasId, snapshot);
    await this.checkpoint(viewer, canvasId, snapshot);
    return saved;
  }

  async listMembers(viewer: CanvasViewerScope, canvasId: string) {
    const { canvas } = await this.load(viewer, canvasId, 'view');
    return canvas.roomId ? [] : this.canvases.listMembers(viewer, canvasId);
  }

  /**
   * The embedded messages, checked against every room the viewer may read. A message outside them is
   * `inaccessible` even when it was deleted, so a refusal never says what happened to it.
   */
  async embeddedMessages(
    viewer: CanvasViewerScope,
    input: { canvasId: string; messageIds: string[] }
  ): Promise<EmbeddedMessage[]> {
    await this.load(viewer, input.canvasId, 'view');
    const [roomIds, stored] = await Promise.all([
      this.rooms.accessibleRoomIds(viewer),
      this.canvases.findMessages(viewer.organizationId, [
        ...new Set(input.messageIds),
      ]),
    ]);
    const readable = new Set(roomIds);
    const byId = new Map(stored.map((each) => [each.message.id, each]));
    return input.messageIds.map((messageId) => {
      const found = byId.get(messageId);
      if (!found) return { messageId, status: 'deleted' };
      if (!readable.has(found.message.room.id)) {
        return { messageId, status: 'inaccessible' };
      }
      if (found.deletedAt) return { messageId, status: 'deleted' };
      return { messageId, status: 'ok', message: found.message };
    });
  }

  async linkCard(
    viewer: CanvasViewerScope,
    canvasId: string
  ): Promise<CanvasLinkCardResult> {
    const canvas = await this.canvases.findForLink(viewer, canvasId);
    if (
      !canvas ||
      (canvas.roomId && !canvas.roomPolicy) ||
      !canCanvas('view', viewer, this.policyCanvas(canvas, canvas.roomPolicy))
    ) {
      return { status: 'inaccessible' };
    }
    if (canvas.deletedAt) return { status: 'deleted' };

    return {
      status: 'ok',
      canvas: {
        id: canvas.id,
        title: canvas.title,
        icon: canvas.icon,
        coverPreset: canvas.coverPreset,
        roomId: canvas.roomId,
        roomKind: canvas.roomKind,
        roomName: canvas.roomName,
        excerpt: await canvasExcerpt(canvas.markdown, (userIds) =>
          this.canvases.workspaceUserNames(viewer.organizationId, userIds)
        ),
        updatedAt: canvas.updatedAt,
        updatedByName: canvas.updatedByName,
      },
    };
  }

  async share(viewer: CanvasViewerScope, input: ShareCanvasInput) {
    await this.load(viewer, input.canvasId, 'manageSharing');
    const userIds = [...new Set(input.userIds)];
    const members = await this.workspaceMembers.count(
      viewer.organizationId,
      userIds
    );
    if (members !== userIds.length) throw canvasError('NOT_A_MEMBER');
    await this.canvases.share(viewer, input.canvasId, userIds, input.role);
  }

  async updateMemberRole(
    viewer: CanvasViewerScope,
    input: { canvasId: string; userId: string; role: CanvasRole }
  ) {
    await this.load(viewer, input.canvasId, 'manageSharing');
    await this.canvases.setMemberRole(
      viewer,
      input.canvasId,
      input.userId,
      input.role
    );
  }

  async removeMember(
    viewer: CanvasViewerScope,
    input: { canvasId: string; userId: string }
  ) {
    const { canvas } = await this.load(
      viewer,
      input.canvasId,
      input.userId === viewer.userId ? 'view' : 'manageSharing'
    );
    if (canvas.roomId) throw canvasError('FORBIDDEN');
    await this.canvases.removeMember(viewer, input.canvasId, input.userId);
  }
}
