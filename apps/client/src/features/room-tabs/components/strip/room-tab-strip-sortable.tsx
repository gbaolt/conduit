'use client';

import type { RoomTabKey } from '@conduit/contract';
import {
  Sortable,
  SortableContent,
  SortableItem,
} from '@conduit/ui/components/sortable';
import { MouseSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core';
import {
  createContext,
  type ReactElement,
  type ReactNode,
  use,
  useEffect,
  useRef,
} from 'react';

const RoomTabStripContext = createContext(false);

const MOVE_INSTRUCTIONS =
  'Press Control, Shift and the left or right arrow key to move the focused tab.';

// The mouse-up that ends a drag also fires a click, which would open the link or folder that was dragged.
function swallowNextClick() {
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener('click', swallow, { capture: true, once: true });
  return () => window.removeEventListener('click', swallow, { capture: true });
}

/**
 * Lets the tabs inside it drag into a new order. `tabs` is the order of the tabs that move, Messages left out;
 * null leaves every tab in place, for a viewer who may not edit tabs. A tab drags by the mouse, or a touch
 * long-press; `RoomTabStrip` moves the focused tab with Ctrl+Shift and an arrow key.
 */
export function RoomTabStripSortable({
  tabs,
  onReorder,
  getTabLabel,
  children,
}: {
  tabs: RoomTabKey[] | null;
  onReorder: (tabs: RoomTabKey[]) => void;
  /** The tab's name, which a screen reader announces as it moves. */
  getTabLabel: (tab: RoomTabKey) => string;
  children: ReactNode;
}) {
  const sensors = useSensors(
    // A press that moves less than this is still a click that opens the tab.
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 5 },
    })
  );
  const restoreClick = useRef<(() => void) | null>(null);
  // A drag cut short by unmounting fires no end event, so the click listener goes with the strip.
  useEffect(() => () => restoreClick.current?.(), []);

  if (!tabs) return children;

  const end = () => {
    // A timeout, so the listener outlives the click this mouse-up is about to fire.
    if (restoreClick.current) setTimeout(restoreClick.current);
    restoreClick.current = null;
  };

  return (
    <RoomTabStripContext value>
      <Sortable
        value={tabs}
        getItemLabel={getTabLabel}
        // The announcer's hidden nodes go to the body, not into the tablist. They render only after mount.
        accessibility={{
          container:
            typeof document === 'undefined' ? undefined : document.body,
          screenReaderInstructions: { draggable: MOVE_INSTRUCTIONS },
        }}
        onValueChange={onReorder}
        orientation="horizontal"
        sensors={sensors}
        onDragStart={({ activatorEvent }) => {
          if (activatorEvent instanceof MouseEvent) {
            restoreClick.current = swallowNextClick();
          }
        }}
        onDragEnd={end}
        onDragCancel={end}
      >
        <SortableContent withoutSlot>{children}</SortableContent>
      </Sortable>
    </RoomTabStripContext>
  );
}

/**
 * One tab of the strip, rendered as `render`: a `TabsTrigger`, a link, or a folder's popover trigger. The whole tab
 * is the drag handle. Outside a `RoomTabStripSortable` that sorts, it is `render` unchanged.
 */
export function RoomTabStripItem({
  value,
  render,
  role,
  tabIndex,
}: {
  value: RoomTabKey;
  render: ReactElement;
  /** The tab's own role, which the drag handle's `button` role would replace. */
  role?: string;
  /** The strip's roving tabIndex, which replaces dnd-kit's 0. */
  tabIndex: number;
}) {
  if (!use(RoomTabStripContext)) return render;

  return (
    <SortableItem
      value={value}
      asHandle
      render={render}
      role={role}
      // dnd-kit describes its own keyboard drag, which the strip replaces, and presses a button the tab is not.
      aria-pressed={undefined}
      aria-roledescription={undefined}
      aria-describedby={undefined}
      tabIndex={tabIndex}
      // One focus ring across the strip, a pointer since a click opens the tab, and a dragged tab that stays opaque,
      // lifts above its neighbours and hides the labels it passes over. touch-manipulation, not touch-none, so a
      // swipe across the tabs still scrolls the strip.
      className="focus-visible:ring-ring/50 data-dragging:bg-background! cursor-pointer touch-manipulation focus-visible:ring-3 focus-visible:ring-offset-0 focus-visible:ring-inset data-dragging:z-10 data-dragging:cursor-grabbing data-dragging:rounded-md data-dragging:opacity-100 data-dragging:shadow-sm"
    />
  );
}
