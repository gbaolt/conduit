import { describe, expect, it } from 'vitest';

import {
  prefetchTargetCanvasId,
  readTabStripOverflow,
  reorderRoomTabs,
  resolveRoomTab,
  tabStripScrollDelta,
  updateMountedCanvasTabs,
} from '../room-tab';

describe('resolveRoomTab', () => {
  it('opens Messages without waiting for the canvases', () => {
    expect(resolveRoomTab('messages', 'pending')).toBe('messages');
  });

  it('opens Files & links without waiting for the canvases', () => {
    expect(resolveRoomTab('files', 'pending')).toBe('files');
    expect(resolveRoomTab('files', 'failed')).toBe('files');
    expect(resolveRoomTab('files', ['c1'])).toBe('files');
  });

  it('waits for the canvases before opening one', () => {
    expect(resolveRoomTab('c1', 'pending')).toBeNull();
    expect(resolveRoomTab('canvas', 'pending')).toBeNull();
  });

  it('opens a canvas of the room by id', () => {
    expect(resolveRoomTab('c2', ['c1', 'c2'])).toBe('c2');
  });

  it('opens the first canvas for an old ?tab=canvas link', () => {
    expect(resolveRoomTab('canvas', ['c1', 'c2'])).toBe('c1');
    expect(resolveRoomTab('canvas', [])).toBe('messages');
  });

  it('falls back to Messages for a canvas the room no longer has', () => {
    expect(resolveRoomTab('gone', ['c1'])).toBe('messages');
  });

  it('still opens an id when the list failed, so its view can explain', () => {
    expect(resolveRoomTab('c1', 'failed')).toBe('c1');
    expect(resolveRoomTab('canvas', 'failed')).toBe('messages');
  });
});

describe('prefetchTargetCanvasId', () => {
  const validCuid = 'cm1234567890abcdefghij123';

  it('returns the resolved canvas id when active is a canvas', () => {
    expect(prefetchTargetCanvasId('c1', 'c1')).toBe('c1');
    expect(prefetchTargetCanvasId('canvas', 'c1')).toBe('c1');
    expect(prefetchTargetCanvasId(validCuid, validCuid)).toBe(validCuid);
  });

  it('never treats Files & links as a canvas to warm', () => {
    expect(prefetchTargetCanvasId('files', 'files')).toBeNull();
    expect(prefetchTargetCanvasId('files', null)).toBeNull();
  });

  it('returns null when active resolved to Messages', () => {
    expect(prefetchTargetCanvasId('messages', 'messages')).toBeNull();
    expect(prefetchTargetCanvasId('gone', 'messages')).toBeNull();
  });

  it('returns a CUID-shaped ?tab=<canvasId> while the room canvases list is still pending', () => {
    expect(prefetchTargetCanvasId(validCuid, null)).toBe(validCuid);
  });

  it('returns null while pending for typos, arbitrary strings, or reserved tab names', () => {
    expect(prefetchTargetCanvasId('messages', null)).toBeNull();
    expect(prefetchTargetCanvasId('canvas', null)).toBeNull();
    expect(prefetchTargetCanvasId('', null)).toBeNull();
    expect(prefetchTargetCanvasId('c1', null)).toBeNull();
    expect(prefetchTargetCanvasId('not-a-cuid', null)).toBeNull();
    expect(
      prefetchTargetCanvasId('CM1234567890abcdefghij123', null)
    ).toBeNull();
  });
});

describe('updateMountedCanvasTabs', () => {
  it('leaves mounted list empty while on Messages or pending', () => {
    expect(updateMountedCanvasTabs([], 'messages', ['c1'])).toEqual([]);
    expect(updateMountedCanvasTabs([], null, null)).toEqual([]);
  });

  it('keeps visited canvases mounted when switching back to Messages', () => {
    const visited = updateMountedCanvasTabs([], 'c1', ['c1', 'c2']);
    expect(visited).toEqual(['c1']);
    expect(updateMountedCanvasTabs(visited, 'messages', ['c1', 'c2'])).toEqual([
      'c1',
    ]);
  });

  it('moves a revisited canvas to the most-recent slot and evicts the oldest past the cap', () => {
    const afterTwo = updateMountedCanvasTabs(
      ['c1'],
      'c2',
      ['c1', 'c2', 'c3'],
      2
    );
    expect(afterTwo).toEqual(['c1', 'c2']);
    const revisited = updateMountedCanvasTabs(
      afterTwo,
      'c1',
      ['c1', 'c2', 'c3'],
      2
    );
    expect(revisited).toEqual(['c2', 'c1']);
    const evicted = updateMountedCanvasTabs(
      revisited,
      'c3',
      ['c1', 'c2', 'c3'],
      2
    );
    expect(evicted).toEqual(['c1', 'c3']);
  });

  it('never mounts Files & links as a canvas', () => {
    expect(updateMountedCanvasTabs([], 'files', null)).toEqual([]);
    expect(updateMountedCanvasTabs(['c1'], 'files', ['c1'])).toEqual(['c1']);
    expect(updateMountedCanvasTabs(['c1'], 'files', null)).toEqual(['c1']);
  });

  it('prunes canvases removed from the room', () => {
    expect(updateMountedCanvasTabs(['c1', 'c2'], 'messages', ['c2'])).toEqual([
      'c2',
    ]);
  });
});

describe('readTabStripOverflow', () => {
  it('reports no overflow when tabs fit inside the viewport', () => {
    expect(
      readTabStripOverflow({
        scrollLeft: 0,
        clientWidth: 400,
        scrollWidth: 400,
      })
    ).toEqual({ canScrollStart: false, canScrollEnd: false });
    expect(
      readTabStripOverflow({
        scrollLeft: 0,
        clientWidth: 400,
        scrollWidth: 320,
      })
    ).toEqual({ canScrollStart: false, canScrollEnd: false });
  });

  it('reports only end overflow at the start edge', () => {
    expect(
      readTabStripOverflow({
        scrollLeft: 0,
        clientWidth: 400,
        scrollWidth: 700,
      })
    ).toEqual({ canScrollStart: false, canScrollEnd: true });
  });

  it('reports both edges when scrolled into the middle', () => {
    expect(
      readTabStripOverflow({
        scrollLeft: 120,
        clientWidth: 400,
        scrollWidth: 700,
      })
    ).toEqual({ canScrollStart: true, canScrollEnd: true });
  });

  it('reports only start overflow at the end edge', () => {
    expect(
      readTabStripOverflow({
        scrollLeft: 300,
        clientWidth: 400,
        scrollWidth: 700,
      })
    ).toEqual({ canScrollStart: true, canScrollEnd: false });
  });

  it('ignores subpixel rounding within 1px of either edge', () => {
    expect(
      readTabStripOverflow({
        scrollLeft: 0.75,
        clientWidth: 400,
        scrollWidth: 401.5,
      })
    ).toEqual({ canScrollStart: false, canScrollEnd: false });
  });
});

describe('tabStripScrollDelta', () => {
  it('scrolls by 75% of the viewport width in the requested direction', () => {
    expect(tabStripScrollDelta(400, 'next')).toBe(300);
    expect(tabStripScrollDelta(400, 'prev')).toBe(-300);
  });

  it('enforces a 120px minimum step on narrow viewports', () => {
    expect(tabStripScrollDelta(100, 'next')).toBe(120);
    expect(tabStripScrollDelta(100, 'prev')).toBe(-120);
  });
});

describe('reorderRoomTabs', () => {
  const tabs = [
    { key: 'messages', hidden: false },
    { key: 'canvas:a', hidden: false },
    { key: 'files', hidden: false },
    { key: 'folder:f', hidden: true },
    { key: 'link:l', hidden: false },
  ] as const;

  it('saves the shown tabs in their new order behind Messages', () => {
    expect(
      reorderRoomTabs(tabs, ['link:l', 'canvas:a', 'files']).order
    ).toEqual(['messages', 'link:l', 'canvas:a', 'folder:f', 'files']);
  });

  it('keeps a hidden tab in its slot and hidden', () => {
    const layout = reorderRoomTabs(tabs, ['files', 'link:l', 'canvas:a']);
    expect(layout.order[3]).toBe('folder:f');
    expect(layout.hidden).toEqual(['folder:f']);
  });

  it('keeps Messages first even when the drop names it', () => {
    expect(
      reorderRoomTabs(tabs, ['link:l', 'canvas:a', 'files']).order[0]
    ).toBe('messages');
  });

  it('keeps the saved order when the shown tabs changed during the drag', () => {
    const unchanged = ['messages', 'canvas:a', 'files', 'folder:f', 'link:l'];
    expect(reorderRoomTabs(tabs, ['files', 'canvas:a']).order).toEqual(
      unchanged
    );
    expect(
      reorderRoomTabs(tabs, ['files', 'canvas:a', 'link:gone']).order
    ).toEqual(unchanged);
  });
});
