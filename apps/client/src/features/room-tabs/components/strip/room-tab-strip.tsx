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
import {
  Fragment,
  type KeyboardEvent,
  type ReactElement,
  useState,
} from 'react';

import { useSetRoomTabLayout } from '@/services/room-tabs/hooks';
import { roomTabsQuery } from '@/services/room-tabs/queries';
import { roomQuery } from '@/services/rooms/queries';
import { useWorkspaceRole } from '@/services/workspaces/hooks';

import { useRoomTabKeyboardMove } from '../../hooks/use-room-tab-keyboard-move';
import {
  activeRoomTabKey,
  type RoomTabFocus,
  roomTabFocusTarget,
  roomTabStop,
} from '../../lib/room-tab-keys';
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

/** What every tab of the strip takes for roving focus, so the whole strip is one Tab stop. */
type RoomTabNav = {
  tabIndex: number;
  'data-room-tab': RoomTabKey;
  'aria-keyshortcuts'?: string;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  onFocus: () => void;
};

/** The arrow keys that, with Ctrl+Shift, move the focused tab one place. */
const MOVE_KEYS: Partial<Record<string, -1 | 1>> = {
  ArrowLeft: -1,
  ArrowRight: 1,
};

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
  }: RoomTabStripProps,
  nav: RoomTabNav
): ReactElement {
  switch (row.kind) {
    case 'messages':
      return (
        <TabsTrigger value="messages" className={TRIGGER_CLASS} {...nav}>
          <IconMessageCircle />
          Messages
        </TabsTrigger>
      );
    case 'files':
      return (
        <TabsTrigger value="files" className={TRIGGER_CLASS} {...nav}>
          <IconPaperclip />
          Files &amp; links
        </TabsTrigger>
      );
    case 'canvas': {
      const { canvas } = row;
      return (
        <TabsTrigger
          value={canvas.id}
          {...nav}
          onPointerEnter={() => onPrefetchCanvas(canvas.id)}
          onPointerLeave={onCancelPrefetch}
          onFocus={() => {
            nav.onFocus();
            onPrefetchCanvas(canvas.id);
          }}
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
          {...nav}
        />
      );
    case 'link':
      return <RoomTabLink bookmark={row.bookmark} {...nav} />;
  }
}

/**
 * The shown tabs in their saved order. A viewer who may edit tabs drags every tab but Messages into a new order,
 * which every member sees, or moves the focused tab with Ctrl+Shift and an arrow key. Moving waits for the saved
 * order and the canvases, since a layout saved without a canvas would show that canvas again at the end.
 *
 * The strip is one Tab stop: the open tab, or the tab focused last. The arrow keys, Home and End move focus through
 * every tab, folders and links included, which the tab list's own roving focus would skip.
 */
export function RoomTabStrip({
  canvases,
  activeTab,
  ...props
}: RoomTabStripProps & {
  /** The room's canvases, undefined until they load. */
  canvases: Canvas[] | undefined;
  /** The open `?tab=` value. */
  activeTab: string;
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
  const reorder = (order: RoomTabKey[]) =>
    setLayout.mutateAsync({ roomId, ...reorderRoomTabs(rows, order) });
  const keyboard = useRoomTabKeyboardMove(movable, reorder);
  // While keyboard moves wait to be saved, the strip shows their order.
  const byKey = new Map(shown.map((row) => [row.key, row]));
  const displayed = keyboard.order
    ? [
        ...shown.filter((row) => !movable?.includes(row.key)),
        ...keyboard.order.flatMap((key) => byKey.get(key) ?? []),
      ]
    : shown;
  const [focus, setFocus] = useState<RoomTabFocus>(null);
  const keys = displayed.map((row) => row.key);
  const active = activeRoomTabKey(activeTab);
  const stop = roomTabStop(keys, active, focus);

  const navOf = (key: RoomTabKey): RoomTabNav => ({
    tabIndex: key === stop ? 0 : -1,
    'data-room-tab': key,
    'aria-keyshortcuts': movable?.includes(key)
      ? 'Control+Shift+ArrowLeft Control+Shift+ArrowRight'
      : undefined,
    onFocus: () => setFocus({ key, active }),
    onKeyDown: (event) => {
      const arrow = MOVE_KEYS[event.key];
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && arrow) {
        keyboard.move(key, arrow);
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      // Leaves Alt+Left and Cmd+Left to the browser, as the tab list's own handling does.
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const target = roomTabFocusTarget(keys, key, event.key);
      if (!target) return;
      // Stops the tab list's own arrow handling, which knows only its panel tabs.
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget
        .closest('[role="tablist"]')
        ?.querySelector<HTMLElement>(`[data-room-tab="${target}"]`)
        ?.focus();
    },
  });

  return (
    <RoomTabStripSortable
      tabs={keyboard.order ?? movable}
      getTabLabel={(key) => {
        const row = rows.find((one) => one.key === key);
        return row ? roomTabTitle(row) : key;
      }}
      onReorder={(order) => {
        // A drag saves its own order, so a keyboard run waiting to be saved is dropped.
        keyboard.cancel();
        void reorder(order).catch(() => {});
      }}
    >
      {displayed.map((row) => {
        const nav = navOf(row.key);
        const tab = roomTabElement(row, props, nav);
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
            tabIndex={nav.tabIndex}
            render={tab}
          />
        );
      })}
    </RoomTabStripSortable>
  );
}
