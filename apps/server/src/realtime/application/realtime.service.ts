import {
  checkChannel,
  type LiveStream,
  type WorkspaceRole,
} from '@conduit/contract';
import { Inject, Injectable } from '@nestjs/common';

import { CanvasesService } from '@/canvases/application/canvases.service';
import { LiveQueries } from '@/realtime/domain/live-queries.port';
import { realtimeError } from '@/realtime/domain/realtime-errors';
import { RoomsRepository } from '@/rooms/domain/rooms.repository';

import { queryFor } from './live-streams';

export type RealtimeViewer = {
  userId: string;
  organizationId: string;
  workspaceRole: WorkspaceRole;
};

@Injectable()
export class RealtimeService {
  constructor(
    @Inject(LiveQueries) private readonly liveQueries: LiveQueries,
    @Inject(RoomsRepository) private readonly channels: RoomsRepository,
    @Inject(CanvasesService)
    private readonly canvases: Pick<CanvasesService, 'load'>
  ) {}

  /**
   * Checks the viewer's access now. A sealed query lives 60 s and the client renews it through here,
   * so someone who loses access stops receiving changes within a minute.
   */
  async seal(viewer: RealtimeViewer, stream: LiveStream) {
    if ('canvasId' in stream) {
      await this.canvases.load(viewer, stream.canvasId, 'view');
    }
    if ('roomId' in stream) {
      const channel = await this.channels.find(viewer, stream.roomId);
      if (!channel || checkChannel('view', viewer.workspaceRole, channel)) {
        throw realtimeError('NOT_FOUND');
      }
    }
    return this.liveQueries.seal(queryFor(stream, viewer));
  }
}
