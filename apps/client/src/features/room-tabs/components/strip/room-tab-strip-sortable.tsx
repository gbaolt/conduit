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
 * long-press; the keyboard path is the Tabs page of the room's details.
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
}: {
  value: RoomTabKey;
  render: ReactElement;
  /** The tab's own role, which the drag handle's `button` role would replace. */
  role?: string;
}) {
  if (!use(RoomTabStripContext)) return render;

  return (
    <SortableItem
      value={value}
      asHandle
      render={render}
      role={role}
      // dnd-kit describes a keyboard drag, which the strip does not offer, and presses a button the tab is not.
      aria-pressed={undefined}
      aria-roledescription={undefined}
      aria-describedby={undefined}
      // The tab moves under the pointer, so it stays opaque and lifts above its neighbours. touch-manipulation,
      // not touch-none, so a swipe across the tabs still scrolls the strip.
      // Drops dnd-kit's tabIndex 0. Each tab stays a Tab stop through its native focusability, since a wrapped
      // tab is outside the tab list's roving focus.
      tabIndex={undefined}
      // One focus ring across the strip, a pointer since a click opens the tab, and a dragged tab that hides the
      // labels it passes over.
      className="focus-visible:ring-ring/50 data-dragging:bg-background! cursor-pointer touch-manipulation focus-visible:ring-3 focus-visible:ring-offset-0 focus-visible:ring-inset data-dragging:z-10 data-dragging:cursor-grabbing data-dragging:rounded-md data-dragging:opacity-100 data-dragging:shadow-sm"
    />
  );
}
