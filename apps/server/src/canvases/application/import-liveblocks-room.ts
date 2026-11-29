import { Logger } from '@nestjs/common';
import { decodeUpdate } from 'yjs';

import type {
  CanvasesRepository,
  CanvasYjsImportResult,
} from '@/canvases/domain/canvases.repository';
import {
  type LiveblocksPort,
  liveblocksRoomId,
} from '@/canvases/domain/liveblocks.port';

const logger = new Logger(importLiveblocksRoom.name);

export async function importLiveblocksRoom(
  canvases: CanvasesRepository,
  liveblocks: LiveblocksPort,
  { id, organizationId }: { id: string; organizationId: string }
): Promise<CanvasYjsImportResult> {
  const claim = await canvases.claimYjsImport(id);
  if (!claim) return 'importing';

  const roomId = liveblocksRoomId(organizationId, id);
  if (claim.phase === 'export') {
    const update = await liveblocks.exportYjs(roomId);
    if (update) decodeUpdate(update);
    const result = await canvases.storeYjsImport(id, claim.startedAt, update);
    if (result === 'reseeded')
      logger.warn(`Reseeding canvas ${id} from its snapshot.`);
    if (result !== 'imported') return result;
  }

  await liveblocks.disconnectRoom(roomId);
  await liveblocks.deleteRoom(roomId);
  return (await canvases.finishYjsImport(id, claim.startedAt))
    ? 'imported'
    : 'importing';
}
