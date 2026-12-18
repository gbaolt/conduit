'use client';

import type { RoomTabKey } from '@conduit/contract';
import { Sortable, SortableItem } from '@conduit/ui/components/sortable';
import { createContext, type ReactElement, type ReactNode, use } from 'react';

const RoomTabStripContext = createContext(false);

const MOVE_INSTRUCTIONS =
  'Press Control, Shift and the left or right arrow key to move the focused tab.';

/**
 * Lets the tabs inside it drag into a new order. `tabs` is the order of the tabs that move, Messages left out;
 * null leaves every tab in place, for a viewer who may not edit tabs. A tab drags by the mouse, or a touch
 * long-press; `RoomTabStrip` moves the focused tab with Ctrl+Shift and an arrow key, since Space and Enter open it.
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
  if (!tabs) return children;

  return (
    <RoomTabStripContext value>
      <Sortable
        label="Room tab order"
        value={tabs}
        getItemLabel={getTabLabel}
        onValueChange={onReorder}
        orientation="horizontal"
        keyboard={false}
        instructions={MOVE_INSTRUCTIONS}
        className="contents"
      >
        {children}
      </Sortable>
    </RoomTabStripContext>
  );
}

/**
 * One tab of the strip, rendered as `render`: a `TabsTrigger`, a link, or a folder's popover trigger. The whole tab
 * starts a drag. Outside a `RoomTabStripSortable` that sorts, it is `render` unchanged.
 */
export function RoomTabStripItem({
  value,
  render,
}: {
  value: RoomTabKey;
  render: ReactElement;
}) {
  if (!use(RoomTabStripContext)) return render;

  return (
    <SortableItem
      value={value}
      asHandle
      render={render}
      // One focus ring across the strip, and a pointer since a click opens the tab. The copy that follows the pointer
      // is opaque, so it hides the labels it passes over. touch-manipulation, not touch-none, so a swipe across the
      // tabs still scrolls the strip.
      className="focus-visible:ring-ring/50 data-drag-preview:bg-background! cursor-pointer touch-manipulation focus-visible:ring-3 focus-visible:ring-offset-0 focus-visible:ring-inset data-drag-preview:rounded-md"
    />
  );
}
