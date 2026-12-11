import type {
  ResolvedRoomTab,
  RoomTabKey,
  RoomTabLayout,
} from '@conduit/contract';
import { parseAsString } from 'nuqs';

/** `?tab=` holds `messages`, `files`, or a canvas id. Messages is the default, so it leaves the URL clean. */
export const roomTabParam = parseAsString.withDefault('messages');

/** What the room's canvas list is while the tab is chosen. */
export type RoomCanvasIds = readonly string[] | 'pending' | 'failed';

/** The Files & links tab. Like Messages it is not a canvas, so it opens without the canvas list. */
const FILES_TAB = 'files';

/**
 * The tab `?tab=` opens: `messages`, `files`, a canvas id, or null while the canvases load. `canvas`, from links made when
 * a room had one canvas, opens the first one. An id the loaded list lacks, such as a deleted canvas, falls back
 * to Messages. When the list failed, an id is still opened, so its own view shows why it cannot load.
 */
export function resolveRoomTab(
  tab: string,
  canvases: RoomCanvasIds
): string | null {
  if (tab === 'messages' || tab === FILES_TAB) return tab;
  if (canvases === 'pending') return null;
  if (canvases === 'failed') return tab === 'canvas' ? 'messages' : tab;
  if (tab === 'canvas') return canvases[0] ?? 'messages';
  return canvases.includes(tab) ? tab : 'messages';
}

const CUID_PATTERN = /^c[a-z0-9]{20,32}$/;

/**
 * The canvas id to warm right away while a room tab opens: the resolved canvas id when known,
 * or a CUID-shaped `?tab=<canvasId>` while the room's canvas list is still loading.
 */
export function prefetchTargetCanvasId(
  tab: string,
  active: string | null
): string | null {
  if (active) {
    return active === 'messages' || active === FILES_TAB ? null : active;
  }
  return CUID_PATTERN.test(tab) ? tab : null;
}

const DEFAULT_MAX_MOUNTED_CANVASES = 5;

/**
 * Keeps recently visited canvas tabs mounted (LRU) so switching between Messages and canvases
 * does not tear down the editor or reopen its live document, while pruning deleted canvases.
 */
export function updateMountedCanvasTabs(
  current: readonly string[],
  active: string | null,
  validIds: readonly string[] | null,
  maxMounted = DEFAULT_MAX_MOUNTED_CANVASES
): string[] {
  const allowed = validIds ? new Set(validIds) : null;
  const kept = allowed ? current.filter((id) => allowed.has(id)) : [...current];
  if (!active || active === 'messages' || active === FILES_TAB) return kept;
  if (allowed && !allowed.has(active)) return kept;
  const next = kept.filter((id) => id !== active);
  next.push(active);
  return next.length > maxMounted ? next.slice(next.length - maxMounted) : next;
}

const SCROLL_EPSILON = 1;
const MIN_TAB_SCROLL_STEP = 120;
const TAB_SCROLL_STEP_RATIO = 0.75;

export interface TabStripOverflow {
  canScrollStart: boolean;
  canScrollEnd: boolean;
}

export function readTabStripOverflow(metrics: {
  scrollLeft: number;
  clientWidth: number;
  scrollWidth: number;
}): TabStripOverflow {
  return {
    canScrollStart: metrics.scrollLeft > SCROLL_EPSILON,
    canScrollEnd:
      metrics.scrollLeft + metrics.clientWidth <
      metrics.scrollWidth - SCROLL_EPSILON,
  };
}

export function tabStripScrollDelta(
  clientWidth: number,
  direction: 'prev' | 'next'
): number {
  const step = Math.max(
    MIN_TAB_SCROLL_STEP,
    Math.round(clientWidth * TAB_SCROLL_STEP_RATIO)
  );
  return direction === 'prev' ? -step : step;
}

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
  const order = tabs.map((tab) =>
    tab.hidden || tab.key === 'messages' ? tab.key : (queue.shift() ?? tab.key)
  );
  return {
    order,
    hidden: tabs.filter((tab) => tab.hidden).map((tab) => tab.key),
  };
}
