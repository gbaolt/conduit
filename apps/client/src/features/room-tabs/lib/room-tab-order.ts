import {
  type ResolvedRoomTab,
  type RoomTabKey,
  type RoomTabLayout,
  roomTabLayoutOf,
} from '@conduit/contract';

/**
 * The layout to save after the strip's shown tabs were dragged into `shown` order. Messages stays first, and each
 * hidden tab keeps its slot, so hiding a tab and showing it again puts it back where it was. When `shown` does not
 * hold exactly the shown tabs, as when the tabs changed during the drag, the layout stays as it was.
 */
export function reorderRoomTabs(
  tabs: readonly ResolvedRoomTab[],
  shown: readonly RoomTabKey[]
): RoomTabLayout {
  const slots = tabs.filter((tab) => !tab.hidden && tab.key !== 'messages');
  const moved = new Set(shown);
  const same =
    moved.size === shown.length &&
    shown.length === slots.length &&
    slots.every((tab) => moved.has(tab.key));
  const queue = same ? [...shown] : slots.map((tab) => tab.key);
  return roomTabLayoutOf(
    tabs.map((tab) =>
      tab.hidden || tab.key === 'messages'
        ? tab
        : { key: queue.shift() ?? tab.key, hidden: false }
    )
  );
}
