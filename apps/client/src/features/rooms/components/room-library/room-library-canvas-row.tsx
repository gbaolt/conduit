import type { Canvas } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import { Twemoji } from '@conduit/ui/components/twemoji';
import { IconLayoutBoard } from '@tabler/icons-react';

import { sharedByLine } from '../../lib/room-library';
import {
  RoomLibraryRowBody,
  roomLibraryRowClass,
} from './room-library-row-body';

/** A canvas shared in the room. It opens as that room's tab. */
export function RoomLibraryCanvasRow({
  canvas,
  sharedBy,
  sharedAt,
  onOpen,
}: {
  canvas: Canvas;
  sharedBy: string;
  sharedAt: Date;
  onOpen: (canvasId: string) => void;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      className={roomLibraryRowClass}
      onClick={() => onOpen(canvas.id)}
    >
      <RoomLibraryRowBody
        icon={
          canvas.icon ? (
            <Twemoji className="size-5">{canvas.icon}</Twemoji>
          ) : (
            <IconLayoutBoard />
          )
        }
        title={canvas.title}
        subtitle={sharedByLine(sharedBy, sharedAt)}
      />
    </Button>
  );
}
