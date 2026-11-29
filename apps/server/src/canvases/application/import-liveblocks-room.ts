import { randomUUID } from 'node:crypto';

import { Logger } from '@nestjs/common';
import {
  applyUpdate,
  decodeUpdate,
  diffUpdate,
  Doc,
  encodeStateAsUpdate,
  encodeStateVector,
} from 'yjs';

import { canvasError } from '@/canvases/domain/canvas-errors';
import type {
  CanvasesRepository,
  CanvasYjsImportResult,
} from '@/canvases/domain/canvases.repository';
import {
  type LiveblocksPort,
  liveblocksRoomId,
} from '@/canvases/domain/liveblocks.port';

import { appendCanvasYjs } from './append-canvas-yjs';

const logger = new Logger(importLiveblocksRoom.name);

export async function importLiveblocksRoom(
  canvases: CanvasesRepository,
  liveblocks: LiveblocksPort,
  { id, organizationId }: { id: string; organizationId: string }
): Promise<CanvasYjsImportResult> {
  if (!liveblocks.enabled) throw canvasError('CANVAS_IMPORT_UNAVAILABLE');
  const claim = await canvases.claimYjsImport(id);
  if (!claim) return 'importing';

  const roomId = liveblocksRoomId(organizationId, id);
  if (claim.phase === 'export') {
    await liveblocks.disconnectRoom(roomId);
    const update = await liveblocks.exportYjs(roomId);
    if (update) decodeUpdate(update);
    const result = await canvases.storeYjsImport(id, claim.startedAt, update);
    if (result === 'reseeded')
      logger.warn(`Reseeding canvas ${id} from its snapshot.`);
    if (result !== 'imported') return result;
  }

  await liveblocks.deleteRoom(roomId);
  return (await canvases.finishYjsImport(id, claim.startedAt))
    ? 'imported'
    : 'importing';
}

type SweepResult =
  | { status: 'missing' }
  | { status: 'deleted'; recoveredBytes: number }
  | {
      status: 'remaining';
      recoveredBytes: number;
      deltaBytes: number;
      error: unknown;
    };

export async function sweepLiveblocksRoom(
  canvases: CanvasesRepository,
  liveblocks: LiveblocksPort,
  { id, organizationId }: { id: string; organizationId: string }
): Promise<SweepResult> {
  const roomId = liveblocksRoomId(organizationId, id);
  if (!(await liveblocks.roomExists(roomId))) return { status: 'missing' };

  let deltaBytes = 0;
  let recoveredBytes = 0;
  try {
    await liveblocks.disconnectRoom(roomId);
    const exported = await liveblocks.exportYjs(roomId);
    const updates = await canvases.readImportedYjsUpdates(id);
    if (!updates)
      throw new Error('Canvas is deleted or its import is incomplete.');

    const delta = exported && missingYjsUpdate(updates, exported);
    if (delta) {
      deltaBytes = delta.byteLength;
      await appendCanvasYjs(canvases, {
        canvasId: id,
        clientId: 0n,
        batchId: randomUUID(),
        update: delta,
      });
      recoveredBytes = deltaBytes;
    }

    await liveblocks.deleteRoom(roomId);
    return { status: 'deleted', recoveredBytes };
  } catch (error) {
    return { status: 'remaining', recoveredBytes, deltaBytes, error };
  }
}

function missingYjsUpdate(updates: Uint8Array[], exported: Uint8Array) {
  const doc = new Doc();
  try {
    for (const update of updates) applyUpdate(doc, update);
    const before = Buffer.from(encodeStateAsUpdate(doc));
    const delta = diffUpdate(exported, encodeStateVector(doc));
    applyUpdate(doc, delta);
    return before.equals(encodeStateAsUpdate(doc)) ? null : delta;
  } finally {
    doc.destroy();
  }
}
