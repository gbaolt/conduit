import { maxCanvasYjsUpdateBytes } from '@conduit/contract';
import { Logger } from '@nestjs/common';
import { decodeUpdate } from 'yjs';

import { canvasError } from '@/canvases/domain/canvas-errors';
import type {
  CanvasesRepository,
  CanvasYjsBatch,
} from '@/canvases/domain/canvases.repository';
import { DomainError } from '@/shared/domain/domain-error';

const logger = new Logger(appendCanvasYjs.name);

export async function appendCanvasYjs(
  canvases: CanvasesRepository,
  batch: CanvasYjsBatch,
  defer?: (work: Promise<void>) => void
) {
  if (batch.update.byteLength > maxCanvasYjsUpdateBytes(batch.seed)) {
    throw canvasError('INVALID_YJS_UPDATE');
  }
  try {
    decodeUpdate(batch.update);
  } catch {
    throw canvasError('INVALID_YJS_UPDATE');
  }

  let checkCompaction = true;
  const refusal = await canvases
    .appendYjs(batch)
    .then((shouldCheck) => {
      checkCompaction = shouldCheck;
      return undefined;
    })
    .catch((error: unknown) => {
      if (
        error instanceof DomainError &&
        error.code === 'CANVAS_YJS_SIZE_LIMIT'
      ) {
        return error;
      }
      throw error;
    });
  if (checkCompaction || refusal) {
    const compaction = canvases
      .compactCanvasYjs(batch.canvasId, { atSizeLimit: Boolean(refusal) })
      .catch((error: unknown) => {
        logger.warn(
          `Could not compact Yjs updates for ${batch.canvasId}: ${error}`
        );
      });
    if (defer) defer(compaction);
    else await compaction;
  }
  if (refusal) throw refusal;
}
