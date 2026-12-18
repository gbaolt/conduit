'use client';

import { SidebarGroup, SidebarMenuItem } from '@conduit/ui/components/sidebar';
import {
  Sortable,
  SortableContent,
  SortableItem,
} from '@conduit/ui/components/sortable';
import { cn } from '@conduit/ui/lib/utils';
import {
  type Active,
  closestCenter,
  type CollisionDetection,
  DragOverlay,
  KeyboardSensor,
  type Modifier,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  use,
  useEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import type { SidebarItem } from '../lib/sidebar-groups';

type RoomDndDrag = { item: SidebarItem; preview: ReactNode };

/** A group the viewer reorders by dragging: one of their own channel sections. */
type Section = { id: string; name: string };

const RoomDndContext = createContext<{
  accepts: (item: SidebarItem, groupId: string) => boolean;
  /**
   * True while a section moves. The groups then stop being drop targets, because the keyboard's next position
   * comes from every enabled target, not from `collide`.
   */
  sorting: boolean;
} | null>(null);

/** The row being dragged, or undefined while a section moves. */
const rowOf = (active: Active | null) =>
  (active?.data.current as Partial<RoomDndDrag> | undefined)?.item;

// A row lands on the group under the pointer. A section lands among the other sections, nearest its middle.
const collide: CollisionDetection = (args) => {
  const row = rowOf(args.active);
  const droppableContainers = args.droppableContainers.filter(({ data }) =>
    row ? data.current?.groupId !== undefined : !!data.current?.sortable
  );
  return (row ? pointerWithin : closestCenter)({
    ...args,
    droppableContainers,
  });
};

// A section only moves up and down. A row's preview follows the pointer across groups.
const sectionsMoveVertically: Modifier = ({ active, transform }) =>
  rowOf(active) ? transform : { ...transform, x: 0 };
const MODIFIERS = [sectionsMoveVertically];

/** Marks a row, and the header buttons that open a menu. A press on either never moves its section. */
const ROW = '[data-room-dnd-row]';
const SKIP = '[data-room-dnd-skip]';

// A press on a header button opens its menu, and the press may slide onto an item. The row's own drag
// still starts, because a row is not inside the header buttons.
class RoomMouseSensor extends MouseSensor {
  static activators: typeof MouseSensor.activators = MouseSensor.activators.map(
    ({ eventName, handler }) => ({
      eventName,
      handler: (event, options) =>
        !(event.target as Element).closest(SKIP) && handler(event, options),
    })
  );
}

// Only a section listens for touch. A long-press on a row opens the row's menu instead.
class SectionTouchSensor extends TouchSensor {
  static activators: typeof TouchSensor.activators = TouchSensor.activators.map(
    ({ eventName, handler }) => ({
      eventName,
      handler: (event, options) =>
        !(event.target as Element).closest(`${ROW}, ${SKIP}`) &&
        handler(event, options),
    })
  );
}

// The mouse-up that ends a drag also fires a click. Over a row it would follow the row's link.
function swallowNextClick() {
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener('click', swallow, { capture: true, once: true });
  return () => window.removeEventListener('click', swallow, { capture: true });
}

/**
 * Lets the rows inside it drag onto the groups inside it, and the viewer's `sections` drag into a new order.
 * A row only moves to another group, so a group is its drop target and rows keep their order. A row drags with
 * the mouse only: a touch long-press already opens its menu, which holds every action a drop does. A section
 * drags from anywhere outside its rows with the mouse or a touch long-press, and with the keyboard while it
 * has focus.
 */
export function RoomDnd({
  accepts,
  onDrop,
  sections,
  onSectionsChange,
  children,
}: {
  /** Whether the group takes the row. Only a group that does lights up and gets the drop. */
  accepts: (item: SidebarItem, groupId: string) => boolean;
  onDrop: (item: SidebarItem, groupId: string) => void;
  /** The sections in their order. Each one's group is a `RoomGroup` with `sortable`. */
  sections: Section[];
  onSectionsChange: (sectionIds: string[]) => void;
  children: ReactNode;
}) {
  const sensors = useSensors(
    // A press that moves less than this is still a click on the row's link.
    useSensor(RoomMouseSensor, { activationConstraint: { distance: 6 } }),
    // Only a section listens for touch and keys.
    useSensor(SectionTouchSensor, {
      activationConstraint: { delay: 250, tolerance: 5 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );
  const [row, setRow] = useState<RoomDndDrag | null>(null);
  const [sorting, setSorting] = useState(false);
  const restoreClick = useRef<(() => void) | null>(null);
  // A drag cut short by unmounting fires no end event, so the click listener goes with the component.
  useEffect(() => () => restoreClick.current?.(), []);

  const end = () => {
    setRow(null);
    setSorting(false);
    // A timeout, so the listener outlives the click this mouse-up is about to fire.
    if (restoreClick.current) setTimeout(restoreClick.current);
    restoreClick.current = null;
  };

  return (
    <RoomDndContext value={{ accepts, sorting }}>
      {/* Sortable gives its context an id from useId, so the server and the client render agree on it. */}
      <Sortable
        label="Sidebar section order"
        value={sections}
        getItemValue={(section) => section.id}
        getItemLabel={(section) => section.name}
        onValueChange={(next) => onSectionsChange(next.map(({ id }) => id))}
        sensors={sensors}
        collisionDetection={collide}
        modifiers={MODIFIERS}
        // A section is all buttons and links, which keep their own cursors.
        flatCursor
        onDragStart={({ active, activatorEvent }) => {
          if (rowOf(active)) setRow(active.data.current as RoomDndDrag);
          else setSorting(true);
          if (activatorEvent instanceof MouseEvent) {
            restoreClick.current = swallowNextClick();
          }
        }}
        onDragEnd={({ active, over }) => {
          end();
          const item = rowOf(active);
          const groupId = over?.data.current?.groupId as string | undefined;
          if (item && groupId && accepts(item, groupId)) onDrop(item, groupId);
        }}
        onDragCancel={end}
      >
        <SortableContent withoutSlot>{children}</SortableContent>
        {row &&
          createPortal(
            // No drop animation: it would fly the row back to where it came from, and the row has moved.
            // The overlay is sized to the dragged row, so the preview fills it.
            <DragOverlay dropAnimation={null} className="cursor-grabbing">
              <div className="bg-background text-foreground flex size-full min-w-0 scale-[1.03] items-center gap-2 rounded-md border px-2 text-sm shadow-md transition-[scale,box-shadow] duration-150 ease-out motion-reduce:scale-100 motion-reduce:transition-none starting:scale-100 starting:shadow-none [&_svg]:size-4 [&_svg]:shrink-0">
                {row.preview}
              </div>
            </DragOverlay>,
            document.body
          )}
      </Sortable>
    </RoomDndContext>
  );
}

/**
 * A section's group, which moves while the viewer drags it. A press on one of its rows drags the row instead,
 * and Space or Enter starts a move only while the group itself has focus. Use it where a
 * `SidebarGroup` would go, inside `RoomDnd`. `value` is the section's id.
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
      // dnd-kit sets aria-pressed for its button role, which a group does not take.
      aria-pressed={undefined}
      // The group itself moves, lifted above the others, so it stays opaque.
      className={cn(
        // touch-manipulation, not touch-none, so a swipe over the section still scrolls the sidebar.
        'group/room-dnd-section focus-visible:ring-sidebar-ring data-dragging:bg-sidebar data-dragging:ring-sidebar-border dark:data-dragging:bg-sidebar-accent touch-manipulation focus-visible:ring-2 focus-visible:ring-offset-0 data-dragging:z-10 data-dragging:opacity-100 data-dragging:shadow-md data-dragging:ring-1 dark:data-dragging:shadow-black/60',
        className
      )}
      {...props}
    />
  );
}

/**
 * A row that drags: use it where a `SidebarMenuItem` would go. `preview` is what follows the pointer.
 * Outside `RoomDnd` it is a plain row.
 */
export function RoomDndItem({
  item,
  preview,
  ref,
  className,
  onMouseDown,
  ...props
}: ComponentProps<typeof SidebarMenuItem> & {
  item: SidebarItem;
  preview: ReactNode;
}) {
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: item.id,
    data: { item, preview } satisfies RoomDndDrag,
    disabled: !use(RoomDndContext),
  });

  return (
    <SidebarMenuItem
      {...props}
      ref={(node) => {
        setNodeRef(node);
        if (typeof ref === 'function') ref(node);
        else if (ref) ref.current = node;
      }}
      data-room-dnd-row=""
      className={cn(isDragging && 'opacity-50', className)}
      onMouseDown={(event) => {
        onMouseDown?.(event);
        listeners?.onMouseDown?.(event);
      }}
      // A link and an avatar drag natively, which would take the mouse away from the sensor.
      onDragStart={(event) => event.preventDefault()}
    />
  );
}

/** Makes a group a drop target. `over` is true while a row the group takes is held over it. */
export function useRoomDndDrop(groupId: string) {
  const dnd = use(RoomDndContext);
  const { setNodeRef, isOver, active } = useDroppable({
    // Prefixed: a section's own id already names its sortable item.
    id: `group:${groupId}`,
    data: { groupId },
    // While a section moves, the other sections are the only places it can go.
    disabled: !dnd || dnd.sorting,
  });
  const item = rowOf(active);

  return {
    ref: setNodeRef,
    over: isOver && !!item && !!dnd?.accepts(item, groupId),
  };
}
