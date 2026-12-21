'use client';

import { SidebarGroup, SidebarMenuItem } from '@conduit/ui/components/sidebar';
import { Sortable, SortableItem } from '@conduit/ui/components/sortable';
import {
  transferLists,
  type TransferListsState,
} from '@conduit/ui/lib/transfer';
import { cn } from '@conduit/ui/lib/utils';
import {
  type PrimitiveHandle,
  usePart,
  usePrimitive,
} from '@ui-sdk/react/primitive';
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  type Ref,
  use,
  useCallback,
  useSyncExternalStore,
} from 'react';

import type { SidebarItem } from '../lib/sidebar-groups';

type Transfer = PrimitiveHandle<typeof transferLists>;

/** A sidebar group, which rows drag onto. A `section` is one of the viewer's own, which also drags into a new order. */
export type RoomDndGroup = {
  id: string;
  name: string;
  items: SidebarItem[];
  section: boolean;
};

const RoomDndContext = createContext<Transfer | null>(null);

const subscribeNoop = () => () => {};

function useRoomDndState<T>(
  read: (dnd: Transfer, state: TransferListsState) => T
) {
  const dnd = use(RoomDndContext);
  return useSyncExternalStore(
    dnd ? dnd.instance.subscribe : subscribeNoop,
    () =>
      dnd ? read(dnd, dnd.instance.get() as TransferListsState) : undefined,
    () => undefined
  );
}

function setRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (typeof ref === 'function') ref(value);
  else if (ref) ref.current = value;
}

/**
 * Lets the rows inside it drag onto the groups inside it, and the viewer's sections drag into a new order. A row
 * only moves to another group that takes it, by `accepts`, so a group is its drop target and rows keep their order.
 * A row drags with the mouse only: a touch long-press already opens its menu, which holds every action a drop does.
 * A section drags from anywhere outside its rows with the mouse or a touch long-press, and with the keyboard while
 * it has focus. An agent moves a room with `move(roomId, groupId)` under the same `accepts`.
 */
export function RoomDnd({
  groups,
  label,
  accepts,
  onDrop,
  onSectionsChange,
  children,
}: {
  /** Every group, in order, with the rows it holds. */
  groups: RoomDndGroup[];
  /** The row's name, as a screen reader and an agent hear it. */
  label: (item: SidebarItem) => string;
  /** Whether the group takes the row. Only a group that does lights up and gets the drop. */
  accepts: (item: SidebarItem, groupId: string) => boolean;
  onDrop: (item: SidebarItem, groupId: string) => void;
  onSectionsChange: (sectionIds: string[]) => void;
  children: ReactNode;
}) {
  const rows = new Map(
    groups.flatMap((group) => group.items.map((item) => [item.id, item]))
  );
  const transfer = usePrimitive(transferLists, {
    value: Object.fromEntries(
      groups.map((group) => [group.id, group.items.map(({ id }) => id)])
    ),
    items: [...rows.values()].map((item) => ({
      value: item.id,
      label: label(item),
    })),
    lists: groups.map((group) => ({ value: group.id, label: group.name })),
    accepts: (key, groupId) => {
      const item = rows.get(key);
      return !!item && accepts(item, groupId);
    },
    onValueChange: (_lists, { key, from, to, cancel }) => {
      const item = rows.get(key);
      // A row keeps its place in its group, which sorts its own rows.
      if (!item || from === to) return cancel();
      onDrop(item, to);
    },
  });
  const sections = groups.filter((group) => group.section);

  return (
    <RoomDndContext value={transfer}>
      {usePart(
        transfer,
        'root',
        {},
        {
          'aria-label': 'Sidebar rooms',
          className: 'contents',
          children: (
            <Sortable
              label="Sidebar section order"
              value={sections}
              getItemValue={(section) => section.id}
              getItemLabel={(section) => section.name}
              onValueChange={(next) =>
                onSectionsChange(next.map(({ id }) => id))
              }
              className="contents"
            >
              {children}
            </Sortable>
          ),
        },
        'div'
      )}
    </RoomDndContext>
  );
}

/**
 * A section's group, which moves while the viewer drags it. A press on one of its rows drags the row instead,
 * and Space or Enter starts a move only while the group itself has focus. Use it where a `SidebarGroup` would go,
 * inside `RoomDnd`, keyed by `value`, the section's id.
 */
export function RoomDndSection({
  value,
  className,
  ...props
}: ComponentProps<typeof SidebarGroup> & { value: string }) {
  return (
    <SortableItem
      value={value}
      asHandle
      render={<SidebarGroup />}
      tabIndex={0}
      className={cn(
        // touch-manipulation, not touch-none, so a swipe over the section still scrolls the sidebar.
        'group/room-dnd-section focus-visible:ring-sidebar-ring data-drag-preview:bg-sidebar data-drag-preview:ring-sidebar-border dark:data-drag-preview:bg-sidebar-accent data-moving:ring-sidebar-ring touch-manipulation focus-visible:ring-2 focus-visible:ring-offset-0 data-drag-preview:ring-1 data-moving:ring-2 dark:data-drag-preview:shadow-black/60',
        className
      )}
      {...props}
    />
  );
}

/** A row that drags onto another group: use it where a `SidebarMenuItem` would go. Outside `RoomDnd` it is a plain row. */
export function RoomDndItem({
  item,
  ref,
  className,
  onPointerDown,
  ...props
}: ComponentProps<typeof SidebarMenuItem> & { item: SidebarItem }) {
  const dnd = use(RoomDndContext);
  const dragging = useRoomDndState((transfer, state) =>
    transfer.api.transfer.dragging(state, item.id)
  );
  const bind = useCallback(
    (el: HTMLLIElement | null) => {
      setRef(ref, el);
      const unbind = el && dnd?.api.transfer.bindItem(el, item.id);
      return () => {
        setRef(ref, null);
        unbind?.();
      };
    },
    [dnd, item.id, ref]
  );

  return (
    <SidebarMenuItem
      {...props}
      ref={bind}
      // A press on the row drags the row, never the section around it.
      data-sortable-skip=""
      data-dragging={dragging || undefined}
      className={cn(
        'data-drag-preview:bg-muted! data-drag-preview:text-foreground! data-drag-preview:cursor-grabbing! data-drag-preview:list-none! data-drag-preview:rounded-md! data-drag-preview:border! data-drag-preview:shadow-md! data-dragging:not-data-drag-preview:opacity-50!',
        className
      )}
      onPointerDown={(event) => {
        onPointerDown?.(event);
        if (dnd && event.pointerType !== 'touch')
          dnd.api.pointerdown(event.nativeEvent, item.id);
      }}
      // A link and an avatar drag natively, which would take the pointer away from the drag.
      onDragStart={(event) => event.preventDefault()}
    />
  );
}

/** Makes a group a drop target. `over` is true while a row the group takes is held over it. */
export function useRoomDndDrop(groupId: string) {
  const dnd = use(RoomDndContext);
  const over = useRoomDndState(
    (transfer, state) => transfer.api.over(state) === groupId
  );
  const ref = useCallback(
    (el: HTMLElement | null) =>
      (el && dnd?.api.bindList(el, groupId)) || undefined,
    [dnd, groupId]
  );
  return { ref, over: !!over };
}
