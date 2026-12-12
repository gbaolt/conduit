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
import { Fragment, type ReactElement } from 'react';

import { useSetRoomTabLayout } from '@/services/room-tabs/hooks';
import { roomTabsQuery } from '@/services/room-tabs/queries';
import { roomQuery } from '@/services/rooms/queries';
import { useWorkspaceRole } from '@/services/workspaces/hooks';

import { reorderRoomTabs } from '../../lib/room-tab-order';
import {
  type RoomTabRow,
  roomTabRows,
  roomTabTitle,
} from '../../lib/room-tab-rows';
import { RoomTabFolder } from './room-tab-folder';
import { RoomTabLink } from './room-tab-link';
import {
  RoomTabStripItem,
  RoomTabStripSortable,
} from './room-tab-strip-sortable';

function RoomTabStripCanvasIcon({ canvas }: { canvas: Canvas }) {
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

// As tall as the tab list, so the scroller's clip leaves the focus ring and a dragged tab whole.
const TRIGGER_CLASS =
  'h-8 shrink-0 px-2 after:bottom-0! focus-visible:ring-inset';

type RoomTabStripProps = {
  roomId: string;
  onOpenCanvas: (canvasId: string) => void;
  onPrefetchCanvas: (canvasId: string) => void;
  onCancelPrefetch: () => void;
};

/**
 * One tab of the strip by its kind. Messages, Files & links and a canvas open their panel; a folder opens its
 * popover, and a link opens its address in a new browser tab. It returns the element itself, not a component,
 * so a `RoomTabStripItem` can give it the drag handle's props.
 */
function roomTabElement(
  row: RoomTabRow,
  {
    roomId,
    onOpenCanvas,
    onPrefetchCanvas,
    onCancelPrefetch,
  }: RoomTabStripProps
): ReactElement {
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
        <TabsTrigger value="files" className={TRIGGER_CLASS}>
          <IconPaperclip />
          Files &amp; links
        </TabsTrigger>
      );
    case 'canvas': {
      const { canvas } = row;
      return (
        <TabsTrigger
          value={canvas.id}
          onPointerEnter={() => onPrefetchCanvas(canvas.id)}
          onPointerLeave={onCancelPrefetch}
          onFocus={() => onPrefetchCanvas(canvas.id)}
          onBlur={onCancelPrefetch}
          className={`${TRIGGER_CLASS} max-w-48`}
        >
          <RoomTabStripCanvasIcon canvas={canvas} />
          <span className="truncate">{canvas.title}</span>
        </TabsTrigger>
      );
    }
    case 'folder':
      return (
        <RoomTabFolder
          roomId={roomId}
          folder={row.folder}
          onOpenCanvas={onOpenCanvas}
        />
      );
    case 'link':
      return <RoomTabLink bookmark={row.bookmark} />;
  }
}

/**
 * The shown tabs in their saved order. A viewer who may edit tabs drags every tab but Messages into a new order,
 * which every member sees. Dragging waits for the saved order and the canvases, since a layout saved without a
 * canvas would show that canvas again at the end.
 */
export function RoomTabStrip({
  canvases,
  ...props
}: RoomTabStripProps & {
  /** The room's canvases, undefined until they load. */
  canvases: Canvas[] | undefined;
}) {
  const { roomId } = props;
  const savedTabs = useQuery(roomTabsQuery(roomId));
  const { data: room } = useQuery(roomQuery(roomId));
  const workspaceRole = useWorkspaceRole();
  const setLayout = useSetRoomTabLayout();
  const rows = roomTabRows(savedTabs.data ?? NO_SAVED_TABS, canvases ?? []);
  const shown = rows.filter((row) => !row.hidden);
  const movable =
    savedTabs.data &&
    canvases &&
    room &&
    canChannel('editTabs', workspaceRole, room)
      ? shown.filter((row) => row.kind !== 'messages').map((row) => row.key)
      : null;

  return (
    <RoomTabStripSortable
      tabs={movable}
      getTabLabel={(key) => {
        const row = rows.find((one) => one.key === key);
        return row ? roomTabTitle(row) : key;
      }}
      onReorder={(keys: RoomTabKey[]) =>
        setLayout.mutate({ roomId, ...reorderRoomTabs(rows, keys) })
      }
    >
      {shown.map((row) => {
        const tab = roomTabElement(row, props);
        if (row.kind === 'messages')
          return <Fragment key={row.key}>{tab}</Fragment>;
        // A canvas or Files & links keeps its tab role, which the drag handle's button role would replace.
        const role =
          row.kind === 'canvas' || row.kind === 'files' ? 'tab' : undefined;
        return (
          <RoomTabStripItem
            key={row.key}
            value={row.key}
            role={role}
            render={tab}
          />
        );
      })}
    </RoomTabStripSortable>
  );
}
