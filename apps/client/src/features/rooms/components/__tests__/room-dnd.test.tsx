// @vitest-environment jsdom
import type { Room } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { drag, lift, settle, stubPointerApis } from '@/lib/__tests__/pointer';

import type { SidebarItem } from '../../lib/sidebar-groups';
import {
  RoomDnd,
  type RoomDndGroup,
  RoomDndItem,
  RoomDndSection,
  useRoomDndDrop,
} from '../room-dnd';

const room: Room = {
  id: 'general',
  organizationId: 'o1',
  kind: 'channel',
  name: 'general',
  topic: null,
  description: null,
  visibility: 'public',
  permissions: {
    post: 'everyone',
    reply: 'everyone',
    mentionEveryone: 'everyone',
    tabs: 'everyone',
  },
  isDefault: false,
  archivedAt: null,
  memberCount: 1,
  createdById: null,
  createdAt: new Date(0),
  archivedByName: null,
  membership: {
    role: 'member',
    starredAt: null,
    sectionId: null,
    notify: null,
    mutedAt: null,
    closedAt: null,
  },
};
const item: SidebarItem = { kind: 'channel', id: room.id, channel: room };

const GROUPS: RoomDndGroup[] = [
  { id: 'starred', name: 'Favorites', items: [], section: false },
  { id: 'a', name: 'Alpha', items: [], section: true },
  { id: 'b', name: 'Beta', items: [], section: true },
  { id: 'c', name: 'Gamma', items: [item], section: true },
];

// jsdom lays nothing out, so each test id gets a fixed band. Gamma holds the row, from 400 to 430.
const BANDS: Record<string, [number, number]> = {
  'group-starred': [0, 50],
  'group-a': [100, 150],
  'group-b': [200, 250],
  'group-c': [300, 450],
  row: [400, 430],
};

function rectOf([top, bottom]: [number, number]): DOMRect {
  return {
    x: 0,
    y: top,
    top,
    left: 0,
    width: 200,
    height: bottom - top,
    right: 200,
    bottom,
    toJSON: () => ({}),
  };
}

function Group({
  group,
  children,
}: {
  group: RoomDndGroup;
  children?: ReactNode;
}) {
  const drop = useRoomDndDrop(group.id);
  const props = {
    ref: drop.ref,
    role: 'group',
    'aria-label': group.name,
    'data-testid': `group-${group.id}`,
    'data-drop-over': drop.over || undefined,
    children,
  };
  return group.section ? (
    <RoomDndSection value={group.id} {...props} />
  ) : (
    <div {...props} />
  );
}

function setup({ accepted = true } = {}) {
  const onSectionsChange = vi.fn<(sectionIds: string[]) => void>();
  const onDrop = vi.fn<(item: SidebarItem, groupId: string) => void>();
  const accepts = vi.fn<(item: SidebarItem, groupId: string) => boolean>(
    (_item, groupId) => accepted && groupId !== 'c'
  );
  render(
    <RoomDnd
      groups={GROUPS}
      label={() => '#general'}
      onSectionsChange={onSectionsChange}
      accepts={accepts}
      onDrop={onDrop}
    >
      {GROUPS.map((group) => (
        <Group key={group.id} group={group}>
          {/* Stands in for RoomGroupActions, whose buttons open menus. */}
          <div data-sortable-skip="">
            <Button aria-haspopup="menu">More actions for {group.name}</Button>
          </div>
          {group.items.map((row) => (
            <RoomDndItem key={row.id} item={row} data-testid="row">
              <a href="#general">general</a>
            </RoomDndItem>
          ))}
        </Group>
      ))}
    </RoomDnd>
  );
  return { onSectionsChange, onDrop, accepts };
}

const group = (name: string) => screen.getByRole('group', { name });
const link = () => screen.getByRole('link', { name: 'general' });
const sectionOrder = () =>
  Array.from(document.querySelectorAll('[data-testid^="group-"]')).map((el) =>
    el.getAttribute('aria-label')
  );
// The announcer clears each sentence soon after it speaks, so every sentence is kept as it appears.
const spoken: string[] = [];
const announcer = new MutationObserver((records) => {
  for (const { target } of records)
    if (target instanceof Element && target.hasAttribute('aria-live'))
      spoken.push(target.textContent ?? '');
});
const announced = () => spoken.join(' ');

async function press(target: HTMLElement, key: string) {
  target.focus();
  fireEvent.keyDown(target, { key, code: key === ' ' ? 'Space' : key });
  await settle();
}

beforeEach(() => {
  spoken.length = 0;
  announcer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  stubPointerApis(({ y }) =>
    Array.from(document.querySelectorAll('[data-testid]'))
      .filter((el) => {
        const band = BANDS[el.getAttribute('data-testid') ?? ''];
        return band && y >= band[0] && y < band[1];
      })
      .reverse()
  );
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function getBoundingClientRect(this: Element) {
      return rectOf(BANDS[this.getAttribute('data-testid') ?? ''] ?? [0, 0]);
    }
  );
});

afterEach(() => {
  announcer.disconnect();
  cleanup();
  vi.restoreAllMocks();
});

describe('section reorder by keyboard', () => {
  it('moves the focused section down one place and announces it', async () => {
    const { onSectionsChange } = setup();

    await press(group('Beta'), ' ');
    await waitFor(() =>
      expect(announced()).toContain('Picked up Beta, position 2 of 3.')
    );
    await press(group('Beta'), 'ArrowDown');
    expect(onSectionsChange).not.toHaveBeenCalled();
    await press(group('Beta'), ' ');

    expect(onSectionsChange).toHaveBeenCalledTimes(1);
    expect(onSectionsChange).toHaveBeenCalledWith(['a', 'c', 'b']);
    expect(document.activeElement).toBe(group('Beta'));
  });

  it('puts the section back when Escape cancels the move', async () => {
    const { onSectionsChange } = setup();

    await press(group('Beta'), ' ');
    await press(group('Beta'), 'ArrowDown');
    expect(sectionOrder()).toEqual(['Favorites', 'Alpha', 'Gamma', 'Beta']);
    await press(group('Beta'), 'Escape');

    expect(sectionOrder()).toEqual(['Favorites', 'Alpha', 'Beta', 'Gamma']);
    expect(onSectionsChange).not.toHaveBeenCalled();
  });

  it('does not start a section move from Space on a link inside it', async () => {
    const { onSectionsChange } = setup();

    await press(link(), ' ');

    expect(document.querySelector('[data-moving]')).toBeNull();
    expect(onSectionsChange).not.toHaveBeenCalled();
  });

  it('keeps each section a focusable group with no grip', () => {
    setup();

    expect(screen.queryByRole('button', { name: /^Reorder / })).toBeNull();
    expect(
      ['Alpha', 'Beta', 'Gamma'].map((name) => group(name).tabIndex)
    ).toEqual([0, 0, 0]);
  });
});

describe('row drop on a group', () => {
  const dragRowTo = (y: number) =>
    drag(
      link(),
      [
        { x: 10, y: 415 },
        { x: 10, y: 405 },
        { x: 10, y },
      ],
      { release: false }
    );

  it('drops the row on the group under the pointer, which lights up first', async () => {
    const { onDrop, accepts } = setup();

    await dragRowTo(25);
    expect(group('Favorites').hasAttribute('data-drop-over')).toBe(true);
    expect(group('Gamma').hasAttribute('data-drop-over')).toBe(false);
    await lift(link(), { x: 10, y: 25 });

    expect(accepts).toHaveBeenCalledWith(item, 'starred');
    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(onDrop).toHaveBeenCalledWith(item, 'starred');
    expect(group('Favorites').hasAttribute('data-drop-over')).toBe(false);
  });

  it('does not drop the row on a group that refuses it', async () => {
    const { onDrop } = setup({ accepted: false });

    await dragRowTo(25);
    expect(group('Favorites').hasAttribute('data-drop-over')).toBe(false);
    await lift(link(), { x: 10, y: 25 });

    expect(onDrop).not.toHaveBeenCalled();
  });

  it('drops nothing when the row is let go between groups', async () => {
    const { onDrop } = setup();

    await dragRowTo(25);
    fireEvent.pointerMove(link(), { pointerId: 1, clientX: 10, clientY: 75 });
    await settle();
    expect(group('Favorites').hasAttribute('data-drop-over')).toBe(false);
    await lift(link(), { x: 10, y: 75 });

    expect(onDrop).not.toHaveBeenCalled();
  });

  it('treats a press that barely moves as a click on the link', async () => {
    const { onDrop } = setup();

    await drag(link(), [
      { x: 10, y: 415 },
      { x: 11, y: 416 },
    ]);
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link().dispatchEvent(click);

    expect(onDrop).not.toHaveBeenCalled();
    expect(click.defaultPrevented).toBe(false);
  });

  it('leaves a touch on a row to the row menu', async () => {
    const { onDrop, onSectionsChange } = setup();

    await drag(
      link(),
      [
        { x: 10, y: 415 },
        { x: 10, y: 405 },
        { x: 10, y: 25 },
      ],
      { pointerType: 'touch', hold: 300 }
    );

    expect(onDrop).not.toHaveBeenCalled();
    expect(onSectionsChange).not.toHaveBeenCalled();
  });
});

describe('whole section as the drag trigger', () => {
  const slide = (target: Element, options?: Parameters<typeof drag>[2]) =>
    drag(
      target,
      [
        { x: 10, y: 220 },
        { x: 10, y: 230 },
        { x: 10, y: 430 },
      ],
      options
    );

  it('moves a section dragged by its body with the mouse', async () => {
    const { onSectionsChange } = setup();

    await slide(group('Beta'));

    expect(onSectionsChange).toHaveBeenCalledWith(['a', 'c', 'b']);
  });

  it('leaves a press that slides off a menu button to the menu', async () => {
    const { onSectionsChange } = setup();

    await slide(screen.getByRole('button', { name: 'More actions for Beta' }));

    expect(onSectionsChange).not.toHaveBeenCalled();
  });

  it('moves a section after a touch long-press, and scrolls on a quick swipe', async () => {
    const { onSectionsChange } = setup();

    await slide(group('Beta'), { pointerType: 'touch' });
    expect(onSectionsChange).not.toHaveBeenCalled();

    await slide(group('Beta'), { pointerType: 'touch', hold: 300 });
    expect(onSectionsChange).toHaveBeenCalledWith(['a', 'c', 'b']);
  });
});

describe('agent room moves', () => {
  const move = (agent: ReturnType<typeof createAgent>, groupId: string) =>
    agent.act({
      steps: [
        { ref: 'Sidebar rooms', action: 'move', args: ['general', groupId] },
      ],
    });

  it('lists where each room may go and moves it there under the same rules', async () => {
    const agent = createAgent();
    const { onDrop } = setup();

    const rooms = agent
      .snapshot()
      .find((entry) => entry.label === 'Sidebar rooms');
    expect(JSON.stringify(rooms)).toContain(
      '#general, in Gamma. Moves to: Favorites (starred), Alpha (a), Beta (b).'
    );

    const result = await move(agent, 'starred');
    expect(result.ok, result.error?.message).toBe(true);
    expect(onDrop).toHaveBeenCalledWith(item, 'starred');
  });

  it('refuses a group the room may not go to', async () => {
    const agent = createAgent();
    const { onDrop } = setup({ accepted: false });

    expect((await move(agent, 'starred')).ok).toBe(false);
    expect((await move(agent, 'nowhere')).ok).toBe(false);
    expect(onDrop).not.toHaveBeenCalled();
  });
});
