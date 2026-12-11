'use client';

import {
  canChannel,
  type Canvas,
  type RoomTabKey,
  type RoomTabsState,
} from '@conduit/contract';
import { TabsTrigger } from '@conduit/ui/components/tabs';
import { Twemoji } from '@conduit/ui/components/twemoji';
import {
  IconLayoutBoard,
  IconMessageCircle,
  IconPaperclip,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import type { ComponentProps } from 'react';

import { RoomTabFolder } from '@/features/room-tabs/components/strip/room-tab-folder';
import { RoomTabLink } from '@/features/room-tabs/components/strip/room-tab-link';
import {
  RoomTabStrip,
  roomTabStripButtonClass,
  RoomTabStripItem,
} from '@/features/room-tabs/components/strip/room-tab-strip';
import {
  type RoomTabRow,
  roomTabRows,
} from '@/features/room-tabs/lib/room-tab-rows';
import { useSetRoomTabLayout } from '@/services/room-tabs/hooks';
import { roomTabsQuery } from '@/services/room-tabs/queries';
import { roomQuery } from '@/services/rooms/queries';
import { useWorkspaceRole } from '@/services/workspaces/hooks';

import { reorderRoomTabs } from '../lib/room-tab';

function RoomTabsStripCanvasIcon({ canvas }: { canvas: Canvas }) {
  return canvas.icon ? (
    <Twemoji className="size-4 shrink-0">{canvas.icon}</Twemoji>
  ) : (
    <IconLayoutBoard />
  );
}

/** Before the room's saved tabs load, or when they fail, the strip shows the default order with no folders or links. */
const NO_SAVED_TABS: RoomTabsState = {
  layout: { order: [], hidden: [] },
  folders: [],
  bookmarks: [],
};

const TRIGGER_CLASS = 'h-10 shrink-0 px-2 after:bottom-1!';

/**
 * One tab of the strip by its kind. Messages, Files & links and a canvas open their panel; a folder opens its
 * popover, and a link opens its address in a new browser tab. Every tab but Messages can be dragged.
 */
function RoomTabsStripTab({
  roomId,
  row,
  onOpenCanvas,
  onPrefetchCanvas,
  onCancelPrefetch,
}: {
  roomId: string;
  row: RoomTabRow;
  onOpenCanvas: (canvasId: string) => void;
  onPrefetchCanvas: (canvasId: string) => void;
  onCancelPrefetch: () => void;
}) {
  switch (row.kind) {
    case 'messages':
      return (
        <TabsTrigger value="messages" className={TRIGGER_CLASS}>
          <IconMessageCircle />
          Messages
        </TabsTrigger>
      );
    case 'files':
      return (
        <RoomTabStripItem
          value={row.key}
          role="tab"
          render={
            <TabsTrigger value="files" className={TRIGGER_CLASS}>
              <IconPaperclip />
              Files &amp; links
            </TabsTrigger>
          }
        />
      );
    case 'canvas': {
      const { canvas } = row;
      return (
        <RoomTabStripItem
          value={row.key}
          role="tab"
          render={
            <TabsTrigger
              value={canvas.id}
              onPointerEnter={() => onPrefetchCanvas(canvas.id)}
              onPointerLeave={onCancelPrefetch}
              onFocus={() => onPrefetchCanvas(canvas.id)}
              onBlur={onCancelPrefetch}
              className={`${TRIGGER_CLASS} max-w-48`}
            >
              <RoomTabsStripCanvasIcon canvas={canvas} />
              <span className="truncate">{canvas.title}</span>
            </TabsTrigger>
          }
        />
      );
    }
    case 'folder':
      return (
        <RoomTabStripItem
          value={row.key}
          render={
            <RoomTabFolder
              roomId={roomId}
              folder={row.folder}
              onOpenCanvas={onOpenCanvas}
              className={roomTabStripButtonClass}
            />
          }
        />
      );
    case 'link':
      return (
        <RoomTabStripItem
          value={row.key}
          render={
            <RoomTabLink
              bookmark={row.bookmark}
              className={roomTabStripButtonClass}
            />
          }
        />
      );
  }
}

/**
 * The shown tabs in their saved order. A viewer who may edit tabs drags them into a new order, which every member
 * sees; Messages always leads, so only the tabs after it move, and only once the saved order has loaded.
 */
export function RoomTabsStrip({
  roomId,
  canvases,
  ...tabProps
}: Omit<ComponentProps<typeof RoomTabsStripTab>, 'row'> & {
  canvases: Canvas[];
}) {
  const savedTabs = useQuery(roomTabsQuery(roomId));
  const { data: room } = useQuery(roomQuery(roomId));
  const workspaceRole = useWorkspaceRole();
  const setLayout = useSetRoomTabLayout();
  const rows = roomTabRows(savedTabs.data ?? NO_SAVED_TABS, canvases);
  const shown = rows.filter((row) => !row.hidden);
  const movable =
    savedTabs.data && room && canChannel('editTabs', workspaceRole, room)
      ? shown.filter((row) => row.kind !== 'messages').map((row) => row.key)
      : null;

  return (
    <RoomTabStrip
      tabs={movable}
      onReorder={(keys: RoomTabKey[]) =>
        setLayout.mutate({ roomId, ...reorderRoomTabs(rows, keys) })
      }
    >
      {shown.map((row) => (
        <RoomTabsStripTab
          key={row.key}
          roomId={roomId}
          row={row}
          {...tabProps}
        />
      ))}
    </RoomTabStrip>
  );
}
