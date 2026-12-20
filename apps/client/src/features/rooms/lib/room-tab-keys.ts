import type { RoomTabKey } from '@conduit/contract';

/** The strip's key for the `?tab=` value that is open: `messages`, `files`, `issues`, or a canvas id. */
export function activeRoomTabKey(value: string): RoomTabKey {
  return value === 'messages' || value === 'files' || value === 'issues'
    ? value
    : `canvas:${value}`;
}

/**
 * Where an arrow, Home or End key moves focus from `current`, through every shown tab in strip order: Messages,
 * Files & links, canvases, folders and links alike. The arrows wrap at the ends. Any other key moves nothing.
 */
export function roomTabFocusTarget(
  keys: readonly RoomTabKey[],
  current: RoomTabKey,
  key: string
): RoomTabKey | null {
  const index = keys.indexOf(current);
  if (index === -1) return null;
  switch (key) {
    case 'ArrowLeft':
      return keys[(index - 1 + keys.length) % keys.length]!;
    case 'ArrowRight':
      return keys[(index + 1) % keys.length]!;
    case 'Home':
      return keys[0]!;
    case 'End':
      return keys[keys.length - 1]!;
    default:
      return null;
  }
}

/** The tabs that move in their order after `current` moves one place left (-1) or right (1), or null at an end. */
export function moveRoomTab(
  movable: readonly RoomTabKey[],
  current: RoomTabKey,
  direction: -1 | 1
): RoomTabKey[] | null {
  const from = movable.indexOf(current);
  const to = from + direction;
  if (from === -1 || to < 0 || to >= movable.length) return null;
  const order = [...movable];
  [order[from], order[to]] = [order[to]!, order[from]!];
  return order;
}

/** The tab a viewer last focused, and the tab that was open when they did. */
export type RoomTabFocus = { key: RoomTabKey; active: RoomTabKey } | null;

/**
 * The strip's one Tab stop: the tab focused last, while the same tab is open and it is still shown; otherwise the
 * open tab, or the first tab when the open one is not in the strip, as for a canvas opened from a folder.
 */
export function roomTabStop(
  keys: readonly RoomTabKey[],
  active: RoomTabKey,
  focus: RoomTabFocus
): RoomTabKey | undefined {
  if (focus && focus.active === active && keys.includes(focus.key)) {
    return focus.key;
  }
  return keys.includes(active) ? active : keys[0];
}
