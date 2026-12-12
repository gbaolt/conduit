import { describe, expect, it } from 'vitest';

import { reorderRoomTabs } from '../room-tab-order';

describe('reorderRoomTabs', () => {
  const tabs = [
    { key: 'messages', hidden: false },
    { key: 'canvas:a', hidden: false },
    { key: 'files', hidden: false },
    { key: 'folder:f', hidden: true },
    { key: 'link:l', hidden: false },
  ] as const;
  const unchanged = ['messages', 'canvas:a', 'files', 'folder:f', 'link:l'];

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

  it('keeps Messages first when the drop names it', () => {
    expect(
      reorderRoomTabs(tabs, ['link:l', 'messages', 'canvas:a', 'files']).order
    ).toEqual(unchanged);
  });

  it('keeps the saved order when the shown tabs changed during the drag', () => {
    expect(reorderRoomTabs(tabs, ['files', 'canvas:a']).order).toEqual(
      unchanged
    );
    expect(
      reorderRoomTabs(tabs, ['files', 'canvas:a', 'link:gone']).order
    ).toEqual(unchanged);
  });
});
