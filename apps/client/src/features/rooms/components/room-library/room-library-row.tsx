import type { LibraryItem, ListedFile } from '@conduit/contract';

import { RoomLibraryCanvasRow } from './room-library-canvas-row';
import { RoomLibraryFileRow } from './room-library-file-row';
import { RoomLibraryLinkRow } from './room-library-link-row';

/** The key that keeps one item's row across pages and refetches. */
export function roomLibraryItemKey(item: LibraryItem) {
  switch (item.kind) {
    case 'file':
      return `file:${item.file.id}`;
    case 'canvas':
      return `canvas:${item.canvas.id}`;
    case 'link':
      return `link:${item.messageId}:${item.url}`;
  }
}

/** One file, canvas, or link of the room. */
export function RoomLibraryRow({
  item,
  onOpenFile,
  onOpenCanvas,
}: {
  item: LibraryItem;
  onOpenFile: (file: ListedFile) => void;
  onOpenCanvas: (canvasId: string) => void;
}) {
  switch (item.kind) {
    case 'file':
      return <RoomLibraryFileRow file={item.file} onOpen={onOpenFile} />;
    case 'canvas':
      return (
        <RoomLibraryCanvasRow
          canvas={item.canvas}
          sharedBy={item.sharedBy.name}
          sharedAt={item.sharedAt}
          onOpen={onOpenCanvas}
        />
      );
    case 'link':
      return (
        <RoomLibraryLinkRow
          url={item.url}
          title={item.title}
          domain={item.domain}
        />
      );
  }
}
