// @vitest-environment jsdom
import type { RoomTabKey } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { Fragment } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { drag, settle, stubPointerApis } from '@/lib/__tests__/pointer';

import {
  RoomTabStripItem,
  RoomTabStripSortable,
} from '../room-tab-strip-sortable';

const TABS = ['files', 'canvas:c1', 'folder:f1'] as RoomTabKey[];
const NAMES: Record<string, string> = {
  messages: 'Messages',
  files: 'Files & links',
  'canvas:c1': 'Plan',
  'folder:f1': 'Specs',
};

function Strip({
  tabs,
  onReorder,
  onOpen,
}: {
  tabs: RoomTabKey[] | null;
  onReorder: (tabs: RoomTabKey[]) => void;
  onOpen: (tab: string) => void;
}) {
  const shown = ['messages', ...(tabs ?? TABS)];
  return (
    <div role="tablist">
      <RoomTabStripSortable
        tabs={tabs}
        onReorder={onReorder}
        getTabLabel={(tab) => NAMES[tab]!}
      >
        {shown.map((key) => {
          const tab = (
            <Button role="tab" data-room-tab={key} onClick={() => onOpen(key)}>
              {NAMES[key]}
            </Button>
          );
          return key === 'messages' ? (
            <Fragment key={key}>{tab}</Fragment>
          ) : (
            <RoomTabStripItem
              key={key}
              value={key as RoomTabKey}
              render={tab}
            />
          );
        })}
      </RoomTabStripSortable>
    </div>
  );
}

function setup(tabs: RoomTabKey[] | null = TABS) {
  const onReorder = vi.fn<(tabs: RoomTabKey[]) => void>();
  const onOpen = vi.fn<(tab: string) => void>();
  render(<Strip tabs={tabs} onReorder={onReorder} onOpen={onOpen} />);
  return { onReorder, onOpen };
}

const tab = (name: string) => screen.getByRole('tab', { name });
const order = () =>
  Array.from(document.querySelectorAll('[data-room-tab]')).map((el) =>
    el.getAttribute('data-room-tab')
  );

beforeEach(() => {
  stubPointerApis();
  // Each tab is a 100px column in the order it was first rendered.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function getBoundingClientRect(this: Element) {
      const index = Object.keys(NAMES).indexOf(
        this.getAttribute('data-room-tab') ?? ''
      );
      const left = index < 0 ? 0 : index * 100;
      const width = index < 0 ? 400 : 100;
      return {
        x: left,
        y: 0,
        top: 0,
        left,
        width,
        height: 32,
        right: left + width,
        bottom: 32,
        toJSON: () => ({}),
      };
    }
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('room tab strip drag', () => {
  it('moves a tab dragged past its neighbour and swallows the click the drop fires', async () => {
    const { onReorder, onOpen } = setup();

    await drag(
      tab('Plan'),
      [
        { x: 250, y: 16 },
        { x: 260, y: 16 },
        { x: 360, y: 16 },
      ],
      { release: false }
    );
    // The browser fires the click right after the pointer lifts.
    fireEvent.pointerUp(tab('Plan'), {
      pointerId: 1,
      clientX: 360,
      clientY: 16,
    });
    fireEvent.click(tab('Plan'));
    await settle();

    expect(onReorder).toHaveBeenCalledWith(['files', 'folder:f1', 'canvas:c1']);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('opens a tab pressed without moving it', async () => {
    const { onReorder, onOpen } = setup();

    await drag(tab('Plan'), [
      { x: 250, y: 16 },
      { x: 251, y: 17 },
    ]);
    fireEvent.click(tab('Plan'));

    expect(onOpen).toHaveBeenCalledWith('canvas:c1');
    expect(onReorder).not.toHaveBeenCalled();
  });

  it('cancels mouse pointerdown default on a draggable tab so dragging never starts text selection', () => {
    setup();
    const target = tab('Plan');

    const mouseDown = new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 250,
      clientY: 16,
    });
    target.dispatchEvent(mouseDown);
    expect(mouseDown.defaultPrevented).toBe(true);
    window.dispatchEvent(
      new PointerEvent('pointerup', {
        bubbles: true,
        pointerId: 1,
        pointerType: 'mouse',
      })
    );
  });

  it('never moves Messages, and leaves Space to open the tab', async () => {
    const { onReorder } = setup();

    await drag(tab('Messages'), [
      { x: 50, y: 16 },
      { x: 60, y: 16 },
      { x: 260, y: 16 },
    ]);
    tab('Plan').focus();
    fireEvent.keyDown(tab('Plan'), { key: ' ', code: 'Space' });
    await settle();

    expect(onReorder).not.toHaveBeenCalled();
    expect(document.querySelector('[data-moving]')).toBeNull();
  });

  it('leaves a quick touch swipe to scroll the strip', async () => {
    const { onReorder } = setup();

    await drag(
      tab('Plan'),
      [
        { x: 250, y: 16 },
        { x: 270, y: 16 },
        { x: 360, y: 16 },
      ],
      { pointerType: 'touch' }
    );

    expect(onReorder).not.toHaveBeenCalled();
  });

  it('drags a tab after a touch long-press', async () => {
    const { onReorder } = setup();

    await drag(
      tab('Plan'),
      [
        { x: 250, y: 16 },
        { x: 260, y: 16 },
        { x: 360, y: 16 },
      ],
      { pointerType: 'touch', hold: 300 }
    );

    expect(onReorder).toHaveBeenCalledWith(['files', 'folder:f1', 'canvas:c1']);
  });

  it('keeps every tab in place for a viewer who may not edit tabs', async () => {
    const { onReorder } = setup(null);

    await drag(tab('Plan'), [
      { x: 250, y: 16 },
      { x: 260, y: 16 },
      { x: 360, y: 16 },
    ]);

    expect(screen.queryByRole('group', { name: 'Room tab order' })).toBeNull();
    expect(order()).toEqual(['messages', ...TABS]);
    expect(onReorder).not.toHaveBeenCalled();
  });

  it('lets an agent move a tab by key, and refuses Messages', async () => {
    const agent = createAgent();
    const { onReorder } = setup();
    const move = (key: string, index: number) =>
      agent.act({
        steps: [{ ref: 'Room tab order', action: 'move', args: [key, index] }],
      });

    const moved = await move('folder:f1', 0);
    expect(moved.ok, moved.error?.message).toBe(true);
    expect(onReorder).toHaveBeenCalledWith(['folder:f1', 'files', 'canvas:c1']);
    expect((await move('messages', 0)).ok).toBe(false);
    expect(onReorder).toHaveBeenCalledTimes(1);
  });
});
